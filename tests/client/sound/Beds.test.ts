import { type BedHost, Beds } from "../../../src/client/sound/Beds";
import { setSoloBed, type SynthBus } from "../../../src/client/sound/CuePlayer";

/** Enough of Web Audio to see what a bed does with it. */
function fakeAudio() {
  const sources: any[] = [];
  const gains: any[] = [];
  const param = () => ({ value: 1, setTargetAtTime: vi.fn() });
  const node = (more: object) => ({
    connect: vi.fn((to: unknown) => to),
    disconnect: vi.fn(),
    ...more,
  });
  const ctx: any = {
    currentTime: 3,
    createBufferSource: () => {
      const s = node({ start: vi.fn(), stop: vi.fn() });
      sources.push(s);
      return s;
    },
    createGain: () => {
      const g = node({ gain: param(), context: ctx });
      gains.push(g);
      return g;
    },
    createStereoPanner: () => node({ pan: param() }),
    decodeAudioData: vi.fn(async () => ({ duration: 12.4 })),
  };
  return { ctx, sources, gains };
}

describe("Beds", () => {
  let audio: ReturnType<typeof fakeAudio>;
  let bus: SynthBus | null;
  let changed: (category: any) => void;
  let awake: boolean[];
  let beds: Beds;
  const fetched = vi.fn();

  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  /** The level a bed was last sent to. */
  const level = (i = 0) => {
    const calls = audio.gains[i].gain.setTargetAtTime.mock.calls;
    return calls[calls.length - 1][0];
  };

  beforeEach(() => {
    vi.useFakeTimers();
    audio = fakeAudio();
    bus = { ctx: audio.ctx, out: {} as AudioNode, gain: 0.5 };
    awake = [];
    fetched.mockReset();
    fetched.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(8),
    });
    vi.stubGlobal("fetch", fetched);
    const host: BedHost = {
      synth: () => bus,
      onChange: (l) => {
        changed = l;
        return () => {};
      },
      keepAwake: (on) => awake.push(on),
    };
    beds = new Beds(host);
  });

  afterEach(() => {
    beds.dispose();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fetches nothing until it has something to play", async () => {
    beds.set("amb/sea", 0);
    await settle();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("goes round without a seam, at its level under the channel's", async () => {
    beds.set("amb/sea", 0.6, -0.3);
    await settle();
    const [source] = audio.sources;
    expect(source.loop).toBe(true);
    expect(source.loopEnd - source.loopStart).toBeCloseTo(24);
    const [, from] = source.start.mock.calls[0];
    expect(from).toBeGreaterThanOrEqual(source.loopStart);
    expect(from).toBeLessThan(source.loopEnd);
    expect(level()).toBeCloseTo(0.3);
    expect(awake).toEqual([true]);
  });

  it("starts once, however often it is asked for while it loads", async () => {
    for (let i = 1; i < 6; i++) beds.set("amb/sea", i / 10);
    await settle();
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(audio.sources).toHaveLength(1);
    expect(level()).toBeCloseTo(0.25);
  });

  it("costs nothing when nothing changes", async () => {
    beds.set("amb/sea", 0.5);
    await settle();
    const calls = audio.gains[0].gain.setTargetAtTime.mock.calls.length;
    for (let i = 0; i < 50; i++) beds.set("amb/sea", 0.5);
    expect(audio.gains[0].gain.setTargetAtTime).toHaveBeenCalledTimes(calls);
  });

  it("dies away, stops, then lets its file go", async () => {
    beds.set("amb/sea", 0.5);
    await settle();
    beds.set("amb/sea", 0);
    expect(level()).toBe(0);
    expect(audio.sources[0].stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4_000);
    expect(audio.sources[0].stop).toHaveBeenCalled();
    expect(awake).toEqual([true, false]);

    // Back soon, it needs no new file; back later, it does.
    beds.set("amb/sea", 0.5);
    await settle();
    expect(fetched).toHaveBeenCalledTimes(1);
    beds.set("amb/sea", 0);
    vi.advanceTimersByTime(70_000);
    beds.set("amb/sea", 0.5);
    await settle();
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  it("follows its channel, down to silence and back", async () => {
    beds.set("war/front-battle", 0.8);
    await settle();
    bus = { ...bus!, gain: 1 };
    changed("effects");
    expect(level()).toBeCloseTo(0.8);
    bus = null;
    changed("effects");
    expect(level()).toBe(0);
  });

  it("draws back under a great moment, then returns", async () => {
    beds.set("war/front-battle", 0.8);
    beds.set("amb/sea", 0.8);
    await settle();
    beds.drawBack("effects", 0.4, 2_000);
    expect(level(0)).toBeCloseTo(0.8 * 0.4 * 0.5);
    expect(level(1)).toBeCloseTo(0.8 * 0.5);
    vi.advanceTimersByTime(2_000);
    expect(level(0)).toBeCloseTo(0.8 * 0.5);
  });

  it("comes back at once when the moment is cut short", async () => {
    beds.set("war/front-battle", 0.8);
    beds.set("amb/sea", 0.8);
    await settle();
    beds.drawBack("effects", 0.2, 6_000);
    beds.drawBack("ambience", 0.2, 6_000);
    expect(level(1)).toBeCloseTo(0.8 * 0.2 * 0.5);
    beds.comeBack();
    expect(level(0)).toBeCloseTo(0.8 * 0.5);
    expect(level(1)).toBeCloseTo(0.8 * 0.5);
  });

  it("is silent while the game stands still, then as it was", async () => {
    beds.set("war/front-battle", 0.8);
    beds.set("amb/sea", 0.8);
    await settle();
    beds.drawBack("effects", 0.4, 2_000);
    vi.advanceTimersByTime(500);
    beds.hold(true);
    expect(level(0)).toBe(0);
    expect(level(1)).toBe(0);
    beds.set("amb/sea", 0.5);
    changed("ambience");
    vi.advanceTimersByTime(60_000);
    expect(level(1)).toBe(0);

    beds.hold(false);
    await settle();
    // Under the great moment for as long as was left of it.
    const front = audio.gains.length - 2;
    expect(level(front)).toBeCloseTo(0.8 * 0.4 * 0.5);
    expect(level(front + 1)).toBeCloseTo(0.5 * 0.5);
    vi.advanceTimersByTime(1_500);
    expect(level(front)).toBeCloseTo(0.8 * 0.5);
  });

  it("leaves the test panel the one it listens to", async () => {
    beds.hold(true);
    setSoloBed("amb/sea");
    beds.set("amb/sea", 1);
    beds.set("amb/land", 1);
    await settle();
    expect(level()).toBeCloseTo(0.5);
    expect(audio.sources).toHaveLength(1);
    setSoloBed(null);
    beds.set("amb/sea", 0.9);
    expect(level()).toBe(0);
  });

  it("lets the ambience be heard while its volume is set", async () => {
    beds.set("war/front-battle", 0.8);
    beds.set("amb/desert", 0.8);
    await settle();
    beds.hold(true);
    beds.taste(2_000);
    await settle();
    expect(level(0)).toBe(0);
    expect(level(1)).toBeCloseTo(0.8 * 0.5);
    vi.advanceTimersByTime(1_500);
    beds.taste(2_000);
    vi.advanceTimersByTime(1_500);
    expect(level(1)).toBeCloseTo(0.8 * 0.5);
    vi.advanceTimersByTime(500);
    expect(level(1)).toBe(0);
    beds.hold(false);
    expect(level(1)).toBeCloseTo(0.8 * 0.5);
  });

  it("lends the sea to a page that has no ambience", async () => {
    beds.taste(2_000);
    await settle();
    expect(fetched.mock.calls[0][0]).toContain("amb/sea");
    expect(level()).toBeGreaterThan(0);
    vi.advanceTimersByTime(2_000);
    expect(level()).toBe(0);
  });

  it("waits a minute before asking again for a file that failed", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
    fetched.mockResolvedValue({ ok: false, status: 404 });
    beds.set("amb/sea", 0.5);
    await settle();
    beds.set("amb/sea", 0.6);
    await settle();
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(61_000);
    beds.set("amb/sea", 0.5);
    await settle();
    expect(fetched).toHaveBeenCalledTimes(2);
    warned.mockRestore();
  });

  it("stops everything for good", async () => {
    beds.set("amb/sea", 0.5);
    beds.set("amb/land", 0.5);
    await settle();
    beds.dispose();
    for (const s of audio.sources) expect(s.stop).toHaveBeenCalled();
    beds.set("amb/sea", 1);
    await settle();
    expect(audio.sources).toHaveLength(2);
  });
});
