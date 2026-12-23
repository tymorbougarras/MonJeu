import {
  ThunderController,
  type Flash,
} from "../../../src/client/controllers/ThunderController";
import { setCuePlayer } from "../../../src/client/sound/CuePlayer";
import type { Ear, Heard, Source } from "../../../src/client/sound/Ear";
import type { CueOptions } from "../../../src/client/sound/Sounds";
import type { GameView } from "../../../src/client/view";

describe("ThunderController", () => {
  let flash: ((f: Flash) => void) | null;
  let rolls: CueOptions[];
  let seen: Heard | null;
  let mine: boolean;
  let controller: ThunderController;
  let paused: boolean;

  beforeEach(() => {
    vi.useFakeTimers();
    flash = null;
    rolls = [];
    seen = { gain: 0.8, pan: 0 };
    mine = true;
    paused = false;
    setCuePlayer({
      play: (cue, options) => {
        expect(cue).toBe("world/thunder");
        rolls.push(options ?? {});
      },
      preload: () => {},
      stop: () => {},
    });
    const ear = {
      atPoint: (_x: number, _y: number, { others }: Source) =>
        others ? { gain: 0.1, pan: 0, far: 0.5, others } : seen,
      view: () => ({ left: 0, top: 0, right: 100, bottom: 60 }),
    } as unknown as Ear;
    controller = new ThunderController(
      {
        onLightning: (listener) => {
          flash = listener;
          return () => (flash = null);
        },
      },
      ear,
      {
        myPlayer: () => ({ smallID: () => 1 }),
        isPaused: () => paused,
        ownerID: () => (mine ? 1 : 2),
        isValidCoord: () => true,
        ref: () => 0,
        x: () => 0,
        y: () => 0,
      } as unknown as GameView,
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    setCuePlayer(null);
    vi.useRealTimers();
  });

  it("doesn't roll over a game paused meanwhile", () => {
    flash!({ x: 50, y: 30, power: 1 });
    paused = true;
    vi.advanceTimersByTime(1000);
    expect(rolls).toHaveLength(0);
  });

  it("rolls right after a flash in the middle, later and duller at the edge", () => {
    flash!({ x: 50, y: 30, power: 1 });
    expect(rolls).toHaveLength(0);
    vi.advanceTimersByTime(120);
    expect(rolls).toEqual([{ gain: 0.8, pan: 0, far: 0 }]);
    vi.advanceTimersByTime(5000);
    flash!({ x: 98, y: 30, power: 1 });
    vi.advanceTimersByTime(500);
    expect(rolls).toHaveLength(1);
    vi.advanceTimersByTime(400);
    expect(rolls).toHaveLength(2);
    expect(rolls[1].far).toBeGreaterThan(0.3);
  });

  it("is a murmur over somebody else's land", () => {
    mine = false;
    flash!({ x: 50, y: 30, power: 1 });
    vi.advanceTimersByTime(200);
    expect(rolls).toEqual([{ gain: 0.1, pan: 0, far: 0.5, others: true }]);
  });

  it("follows the strength of the flash", () => {
    flash!({ x: 50, y: 30, power: 0 });
    vi.advanceTimersByTime(200);
    expect(rolls[0].gain).toBeCloseTo(0.4);
  });

  it("lets one roll end before the next: a storm isn't a drum", () => {
    for (let i = 0; i < 20; i++) {
      flash!({ x: 50, y: 30, power: 1 });
      vi.advanceTimersByTime(200);
    }
    expect(rolls).toHaveLength(2);
  });

  it("is silent for a flash that isn't seen, and once the game is over", () => {
    seen = null;
    flash!({ x: 500, y: 30, power: 1 });
    vi.advanceTimersByTime(1000);
    seen = { gain: 1, pan: 0 };
    flash!({ x: 50, y: 30, power: 1 });
    controller.dispose();
    vi.advanceTimersByTime(1000);
    expect(rolls).toHaveLength(0);
    expect(flash).toBeNull();
  });
});
