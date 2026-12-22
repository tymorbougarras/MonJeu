import { MarchSound } from "../../../src/client/sound/MarchSound";
import { listenIn } from "../../util/soundStubs";

describe("MarchSound", () => {
  let heard: ReturnType<typeof listenIn>;
  let march: MarchSound;
  const here = { gain: 1, pan: 0 };
  const few = () => heard.beds.get("order/march-few")!.level;
  const many = () => heard.beds.get("order/march-many")!.level;

  beforeEach(() => {
    vi.useFakeTimers();
    heard = listenIn();
    march = new MarchSound();
  });

  afterEach(() => {
    march.stop();
    heard.stop();
    vi.useRealTimers();
  });

  it("answers the key at once with a handful of boots", () => {
    march.start();
    expect(few()).toBeCloseTo(0.55);
    expect(many()).toBe(0);
  });

  it("grows into a crowd", () => {
    march.start();
    let last = 0;
    for (const share of [0.1, 0.3, 0.6, 1]) {
      march.walk(share, true);
      expect(many()).toBeGreaterThan(last);
      last = many();
    }
    expect(few()).toBe(0);
    expect(many()).toBeCloseTo(1);
  });

  it("falls quiet while they stand and wait", () => {
    march.walk(1, true);
    march.walk(1, false);
    expect(many()).toBeCloseTo(0.35);
  });

  it("stops walking when no news of them comes (the game is paused)", () => {
    march.walk(1, true);
    vi.advanceTimersByTime(1_400);
    expect(many()).toBeGreaterThan(0);
    vi.advanceTimersByTime(200);
    expect(many()).toBe(0);
  });

  it("halts at home and clashes against a country, once", () => {
    march.start();
    march.arrive(0.4, false, here);
    march.arrive(0.4, false, here);
    march.start();
    march.arrive(0.4, true, here);
    march.walk(0.5, true);
    expect(heard.cues).toEqual(["order/halt", "order/clash"]);
    expect(many()).toBe(0);
  });

  it("goes on in silence where nobody looks", () => {
    march.start();
    march.walk(1, true, 0);
    expect(few() + many()).toBe(0);
    march.arrive(1, true, null);
    expect(heard.cues).toEqual([]);
  });
});
