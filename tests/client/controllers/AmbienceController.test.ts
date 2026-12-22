import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { AmbienceController } from "../../../src/client/controllers/AmbienceController";
import type { Ear } from "../../../src/client/sound/Ear";
import type { GameView } from "../../../src/client/view";
import { listenIn } from "../../util/soundStubs";

describe("AmbienceController", () => {
  let heard: ReturnType<typeof listenIn>;
  let controller: AmbienceController;
  let zoom: number;
  /** Everything west of this is sea. */
  let coast: number;
  let nearby: object[];

  const structure = (type: UnitType, distance: number, building = false) => ({
    unit: {
      type: () => type,
      tile: () => 1,
      isUnderConstruction: () => building,
    },
    distSquared: distance ** 2,
  });
  /** What is heard of each bed, those that are silent left out. */
  const look = () => {
    vi.advanceTimersByTime(200);
    return Object.fromEntries(
      [...heard.beds]
        .filter(([, b]) => b.level > 0)
        .map(([n, b]) => [n, b.level]),
    );
  };
  const sun = (mode: string) =>
    window.dispatchEvent(new CustomEvent("sov-day-night", { detail: mode }));

  beforeEach(() => {
    vi.useFakeTimers();
    heard = listenIn();
    zoom = 12;
    coast = 0;
    nearby = [];
    const game = {
      isValidCoord: (x: number, y: number) => x >= 0 && y >= 0,
      ref: (x: number, y: number) => y * 1000 + x,
      isWater: (t: number) => t % 1000 < coast,
      nearbyUnits: () => nearby,
      ticks: () => 0,
      width: () => 1000,
      height: () => 500,
    } as unknown as GameView;
    const ear = {
      scale: () => zoom,
      view: () => ({ left: 0, top: 0, right: 100, bottom: 60 }),
      at: () => ({ gain: 1, pan: 0.3 }),
    } as unknown as Ear;
    controller = new AmbienceController(game, ear);
    controller.init();
    sun("day");
  });

  afterEach(() => {
    controller.dispose();
    heard.stop();
    vi.useRealTimers();
  });

  it("is only wind when the whole Earth is in view", () => {
    zoom = 0.5;
    expect(look()).toEqual({ "amb/sky": 1 });
  });

  it("melts the wind into the land, then loses it", () => {
    zoom = 1.3;
    const between = look();
    expect(between["amb/sky"]).toBeGreaterThan(0);
    expect(between["amb/land"]).toBeGreaterThan(0);
    zoom = 3;
    expect(look()["amb/sky"]).toBeUndefined();
  });

  it("hears the sea where there is sea, on its side", () => {
    coast = 101;
    expect(look()).toEqual({ "amb/sea": 1 });
    coast = 50;
    const both = look();
    expect(both["amb/sea"]).toBeGreaterThan(0.5);
    expect(both["amb/land"]).toBeGreaterThan(0.5);
    expect(heard.beds.get("amb/sea")!.pan).toBeLessThan(0);
  });

  it("puts the birds to bed and wakes the crickets", () => {
    expect(look()).toEqual({ "amb/land": 1 });
    sun("night");
    expect(look()).toEqual({ "amb/night": 1 });
  });

  it("brings the place under the eye out of the landscape", () => {
    nearby = [structure(UnitType.Factory, 0)];
    const level = look();
    expect(level["amb/factory"]).toBe(1);
    expect(level["amb/land"]).toBeCloseTo(0.45);
    expect(heard.beds.get("amb/factory")!.pan).toBeCloseTo(0.3);
    nearby = [];
    expect(look()).toEqual({ "amb/land": 1 });
  });

  it("lets the two nearest places speak, the second lower", () => {
    nearby = [
      structure(UnitType.City, 12),
      structure(UnitType.Port, 4),
      structure(UnitType.Farm, 20),
      structure(UnitType.City, 9),
    ];
    const level = look();
    expect(level["amb/port"]).toBeGreaterThan(level["amb/city"]);
    expect(level["amb/farm"]).toBeUndefined();
  });

  it("doesn't hear a building site as the place it will be", () => {
    nearby = [structure(UnitType.City, 0, true)];
    expect(look()["amb/city"]).toBeUndefined();
  });

  it("needs the ground to be near", () => {
    nearby = [structure(UnitType.City, 0)];
    zoom = 2.4;
    expect(look()["amb/city"]).toBeUndefined();
  });

  it("turns everything down when the game ends", () => {
    look();
    controller.dispose();
    for (const { level } of heard.beds.values()) expect(level).toBe(0);
  });
});
