import { LifeSoundController } from "../../../src/client/controllers/LifeSoundController";
import type { HereView } from "../../../src/client/hud/here/Look";
import type { Ear } from "../../../src/client/sound/Ear";
import { whistleAt } from "../../../src/client/sound/Life";
import type { GameView } from "../../../src/client/view";
import { listenIn } from "../../util/soundStubs";

const NOTHING = {
  beastAt: () => null,
  seaAt: () => null,
  standingAt: () => null,
  traceAt: () => null,
};

describe("LifeSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let controller: LifeSoundController;
  let zoom: number;
  let paused: boolean;
  let dark: boolean;
  let seen: object;
  let trains: { unit: { tile(): number } }[];
  let place: [number, number];

  const wait = (ms: number) => {
    heard.cues.length = 0;
    vi.advanceTimersByTime(ms);
    return [...heard.cues];
  };
  const beast = (kind: string, does = "eat") => ({
    beastAt: () => ({ kind, does, n: 3, x: 0, y: 0 }),
  });

  beforeEach(() => {
    vi.useFakeTimers();
    heard = listenIn();
    [zoom, paused, dark, seen] = [12, false, false, {}];
    [trains, place] = [[], [500, 200]];
    const view = new Proxy({} as HereView, {
      get: (_, name: string) =>
        ({ ...NOTHING, ...seen })[name as keyof typeof NOTHING],
    });
    controller = new LifeSoundController(
      {
        isPaused: () => paused,
        isValidCoord: () => true,
        ref: () => 0,
        x: () => 20,
        width: () => place[0],
        height: () => place[1],
        nearbyUnits: () => trains,
      } as never as GameView,
      {
        scale: () => zoom,
        space: () => null,
        view: () => ({ left: 0, top: 0, right: 40, bottom: 24 }),
      } as unknown as Ear,
      view,
      () => dark,
      () => 0.5,
    );
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
    vi.useRealTimers();
  });

  it("lets a herd say a word now and then, no more", () => {
    seen = beast("cow");
    expect(wait(1000)).toEqual(["life/cow"]);
    expect(wait(27_000)).toEqual([]);
    expect(wait(3000)).toEqual(["life/cow"]);
  });

  it("is silent from higher up, and while the game stands still", () => {
    seen = beast("cow");
    zoom = 4.9;
    expect(wait(5000)).toEqual([]);
    zoom = 12;
    paused = true;
    expect(wait(5000)).toEqual([]);
    paused = false;
    expect(wait(1000)).toEqual(["life/cow"]);
  });

  it("lets those who sleep sleep, and hears those who flee run", () => {
    seen = beast("lion", "rest");
    expect(wait(5000)).toEqual([]);
    seen = beast("lion", "flee");
    expect(wait(1000)).toEqual(["life/grass"]);
  });

  it("hears the sea's things, the wrecks, the streets and the old front", () => {
    const next = (what: object) => {
      seen = what;
      return wait(7000)[0];
    };
    const sea = (kind: string, name: string) => ({
      seaAt: () => ({ kind, name, state: null }),
    });
    expect(next(sea("beast", "sea.humpback"))).toBe("life/whale");
    expect(next(sea("wreck", "sea.wreck.titanic"))).toBe("life/wreck");
    // It lasts: AmbienceController's.
    expect(next(sea("reef", "sea.reef"))).toBeUndefined();
    const house = { standingAt: () => ({ what: "house", harm: "none" }) };
    expect(next(house)).toBe("life/yard");
    dark = true;
    expect(next(house)).toBeUndefined();
    const trench = { mark: "trench", since: 1, fresh: true };
    expect(next({ traceAt: () => trench })).toBeUndefined();
    trench.fresh = false;
    expect(next({ traceAt: () => trench })).toBe("life/crow");
    const eiffel = { what: "wonder", picture: "wonder_eiffel", harm: "none" };
    expect(next({ standingAt: () => eiffel })).toBe("wonder/eiffel");
    expect(wait(30_000)).toEqual([]);
  });

  it("hears a train call as it goes by, now and then", () => {
    trains = [{ unit: { tile: () => 0 } }];
    // The middle of the view is far in the west of so wide a map.
    expect(wait(1000)).toEqual(["life/whistle-america"]);
    expect(wait(14_000)).toEqual([]);
    expect(wait(2000)).toHaveLength(1);
    zoom = 4;
    expect(wait(40_000)).toEqual([]);
  });

  it("knows a train by its part of the world", () => {
    expect(whistleAt(40, -95)).toBe("life/whistle-america");
    expect(whistleAt(48, 2)).toBe("life/whistle-europe");
    expect(whistleAt(35.7, 139)).toBe("life/whistle-asia");
    expect(whistleAt(20, 78)).toBe("life/whistle-asia");
    expect(whistleAt(34, 9)).toBe("life/whistle-steam");
    expect(whistleAt(-33, 151)).toBe("life/whistle-steam");
  });
});
