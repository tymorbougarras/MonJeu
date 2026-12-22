import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type FinaleScene,
  playFinale,
} from "../../src/client/sovnation/Finale";
import { DEFEAT, VICTORY } from "../../src/client/sovnation/FinaleTimes";
import { listenIn } from "../util/soundStubs";

const SCENE: FinaleScene = {
  kind: "victory",
  title: "You won!",
  country: "Tunisia",
  line: "",
  flag: null,
  tones: [
    [200, 20, 40],
    [250, 250, 250],
  ],
};

describe("the last scene of a game", () => {
  let heard: ReturnType<typeof listenIn>;
  let over: boolean;

  const play = async (kind: FinaleScene["kind"]) => {
    over = false;
    void playFinale({ ...SCENE, kind }).then(() => (over = true));
    await vi.advanceTimersByTimeAsync(0);
  };
  const click = async () => {
    window.dispatchEvent(new Event("pointerdown"));
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    heard = listenIn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      createImageData: (w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4),
      }),
      putImageData: () => {},
    } as unknown as RenderingContext);
  });

  afterEach(() => {
    vi.advanceTimersByTime(20_000);
    heard.stop();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("is heard as it is seen, to the end", async () => {
    await play("victory");
    expect(heard.cues).toEqual(["state/victory-scene"]);
    await vi.advanceTimersByTimeAsync(VICTORY.opens * 1000 - 50);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(over).toBe(true);
    // The last rocket still falls behind the end screen.
    expect(heard.stopped).toEqual([]);
  });

  it("falls silent when a click skips it, but not the first ones", async () => {
    await play("defeat");
    expect(heard.cues).toEqual(["state/defeat-scene"]);
    await vi.advanceTimersByTimeAsync(600);
    await click();
    expect(over).toBe(false);
    expect(heard.stopped).toEqual([]);
    await vi.advanceTimersByTimeAsync(800);
    await click();
    expect(over).toBe(true);
    expect(heard.stopped).toEqual(["state/defeat-scene"]);
    await vi.advanceTimersByTimeAsync(DEFEAT.opens * 1000);
    expect(heard.stopped).toHaveLength(1);
  });
});
