import { TerrainType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  AmbienceController,
  holdAmbience,
} from "../../../src/client/controllers/AmbienceController";
import { YEAR } from "../../../src/client/render/gl/utils/Season";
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
  /** 0–1 on the globe; null on the flat map. */
  let space: number | null;
  /** What is in view, in tiles: the middle of Europe if not said. */
  let left: number;
  let top: number;
  let terrain: TerrainType;
  let seconds: number;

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
    space = null;
    left = 490;
    top = 88;
    terrain = TerrainType.Plains;
    // The middle of July (render/gl/utils/Season.ts).
    seconds = YEAR * 0.23;
    const game = {
      isValidCoord: (x: number, y: number) => x >= 0 && y >= 0,
      ref: (x: number, y: number) => y * 1000 + x,
      isWater: (t: number) => t % 1000 < left + coast,
      terrainType: () => terrain,
      nearbyUnits: () => nearby,
      ticks: () => seconds * 10,
      config: () => ({ resourceRegions: () => true }),
      width: () => 1000,
      height: () => 500,
    } as unknown as GameView;
    const ear = {
      scale: () => zoom,
      space: () => space,
      view: () => ({ left, top, right: left + 40, bottom: top + 24 }),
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

  it("plays the one place the test panel holds, then the view again", () => {
    holdAmbience("amb/farm");
    expect(look()).toEqual({ "amb/farm": 1 });
    space = 1;
    expect(look()).toEqual({ "amb/farm": 1 });
    holdAmbience(null);
    expect(look()).toEqual({ "amb/space": 1 });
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
    coast = 41;
    expect(look()).toEqual({ "amb/sea": 1 });
    coast = 20;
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

  /** Tiles of a map of 1000 by 500 as wide as the Earth. */
  const over = (lat: number, lon: number) => {
    left = Math.round(((lon + 169.6) / 362.7) * 1000) - 20;
    top = Math.round(((90.3 - lat) / 175.5) * 500) - 12;
  };

  it("sounds like the part of the world it looks at", () => {
    const loudest = () =>
      Object.entries(look()).sort((a, b) => b[1] - a[1])[0][0];
    for (const [lat, lon, bed] of [
      [50, 10, "amb/land"],
      [40, 22, "amb/south"],
      [36.7, 9.6, "amb/south"],
      [33.6, 8.6, "amb/desert"],
      [24, 12, "amb/desert"],
      [-2, 23, "amb/jungle"],
      [-5, 34, "amb/savanna"],
      [75, 100, "amb/cold"],
    ] as const) {
      over(lat, lon);
      expect(loudest()).toBe(bed);
    }
  });

  it("follows the seasons", () => {
    const january = YEAR * 0.7;
    const loudest = () =>
      Object.entries(look()).sort((a, b) => b[1] - a[1])[0][0];
    // No bird sings over a frozen Europe, nor cicadas in a Greek winter.
    seconds = january;
    expect(loudest()).toBe("amb/cold");
    over(33, 10);
    expect(loudest()).toBe("amb/land");
    // The tropics don't change, and the other side of the Earth has summer.
    over(-2, 23);
    expect(loudest()).toBe("amb/jungle");
    over(-32, 20);
    expect(loudest()).toBe("amb/south");
    seconds = YEAR * 0.23;
    expect(loudest()).toBe("amb/land");
  });

  it("has only wind over the mountains, by night too", () => {
    terrain = TerrainType.Mountain;
    expect(look()).toEqual({ "amb/cold": 1 });
    sun("night");
    expect(look()).toEqual({ "amb/cold": 1 });
  });

  it("melts two countries into each other, no more", () => {
    // From the Sahara to the forest, across the savanna.
    over(8, 20);
    const beds = Object.values(look());
    expect(beds.length).toBeLessThanOrEqual(2);
    const power = beds.reduce((sum, level) => sum + level ** 2, 0);
    expect(power).toBeCloseTo(1);
  });

  it("leaves the wind for the hush of space", () => {
    zoom = 1;
    space = 0.25;
    expect(look()).toEqual({ "amb/sky": 0.75, "amb/space": 0.25 });
    space = 1;
    expect(look()).toEqual({ "amb/space": 1 });
    space = null;
    zoom = 12;
    expect(look()).toEqual({ "amb/land": 1 });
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
