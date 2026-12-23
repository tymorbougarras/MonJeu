import { TerrainType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { seasonAt, YEAR_TICKS } from "@sovnation/engine-lib/game/Seasons";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import {
  AmbienceController,
  holdAmbience,
  type Sky,
} from "../../../src/client/controllers/AmbienceController";
import type { NatureSeen } from "../../../src/client/render/gl/nature/NatureAt";
import type { Ear, Source } from "../../../src/client/sound/Ear";
import type { GameView } from "../../../src/client/view";
import { listenIn, MURMUR } from "../../util/soundStubs";

/** Its water runs there, in tiles from the west: through Bengal. */
const RIVER = 730;
const ME = { smallID: () => 1, units: () => [] };
const FOE = { smallID: () => 2, units: () => [] };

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
  let ticks: number;
  let sky: ReturnType<Sky["skyInView"]>;
  let events: object[];
  let frozen: boolean;
  let dry: boolean;
  let wild: NatureSeen | null;
  let myLand: boolean;

  const structure = (
    type: UnitType,
    distance: number,
    building = false,
    owner: object = ME,
  ) => ({
    unit: {
      owner: () => owner,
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
    // The middle of July.
    ticks = YEAR_TICKS * 0.23;
    events = [];
    frozen = dry = false;
    myLand = true;
    const game = {
      myPlayer: () => ME,
      ownerID: () => (myLand ? 1 : 2),
      worldEvents: { all: () => events },
      isValidCoord: (x: number, y: number) => x >= 0 && y >= 0,
      ref: (x: number, y: number) => y * 1000 + x,
      x: (t: number) => t % 1000,
      y: (t: number) => Math.floor(t / 1000),
      isWater: (t: number) => t % 1000 < left + coast,
      isSolidIce: (t: number) => frozen && t % 1000 < left + coast,
      isDryRiver: (t: number) => dry && t % 1000 < left + coast,
      isCauseway: () => false,
      // A plain, and a river from north to south.
      terrainByte: (t: number) =>
        Math.abs((t % 1000) - RIVER) < 2 ? 0b0000_0001 : 0b1000_0001,
      isLand: (t: number) => t % 1000 >= left + coast,
      terrainType: () => terrain,
      nearbyUnits: () => nearby,
      ticks: () => ticks,
      config: () => ({ seasonAt }),
      width: () => 1000,
      height: () => 500,
    } as unknown as GameView;
    const ear = {
      scale: () => zoom,
      space: () => space,
      view: () => ({ left, top, right: left + 40, bottom: top + 24 }),
      at: (_: number, source?: Source) => ({
        gain: source?.others ? MURMUR : 1,
        pan: 0.3,
      }),
      others: () => (zoom > 5 ? MURMUR : 0),
    } as unknown as Ear;
    sky = null;
    wild = null;
    controller = new AmbienceController(game, ear, {
      skyInView: () => sky,
      natureAt: () => wild,
    });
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

  it("hears no waves on the ice, nor on the bed of a dry river", () => {
    coast = 41;
    frozen = true;
    expect(look()).toEqual({ "amb/cold": 1 });
    frozen = false;
    dry = true;
    expect(look()).toEqual({ "amb/land": 1 });
    dry = false;
    expect(look()).toEqual({ "amb/sea": 1 });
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
    const january = YEAR_TICKS * 0.7;
    const loudest = () =>
      Object.entries(look()).sort((a, b) => b[1] - a[1])[0][0];
    // No bird sings over a frozen Europe, nor cicadas in a Greek winter.
    ticks = january;
    expect(loudest()).toBe("amb/cold");
    over(38, 22);
    expect(loudest()).toBe("amb/land");
    // The tropics don't change, and the other side of the Earth has summer.
    over(-2, 23);
    expect(loudest()).toBe("amb/jungle");
    over(-32, 20);
    expect(loudest()).toBe("amb/south");
    ticks = YEAR_TICKS * 0.23;
    expect(loudest()).toBe("amb/land");
  });

  it("has only wind over the mountains, and their own night", () => {
    terrain = TerrainType.Mountain;
    expect(look()).toEqual({ "amb/cold": 1 });
    sun("night");
    expect(look()).toEqual({ "amb/night-cold": 1 });
  });

  it("gives each part of the world, the sea and the towns their night", () => {
    sun("night");
    const loudest = () =>
      Object.entries(look()).sort((a, b) => b[1] - a[1])[0][0];
    for (const [lat, lon, bed] of [
      [40, 22, "amb/night-south"],
      [24, 12, "amb/night-desert"],
      [-2, 23, "amb/night-jungle"],
      [-5, 34, "amb/night-savanna"],
    ] as const) {
      over(lat, lon);
      expect(loudest()).toBe(bed);
    }
    [left, top] = [490, 88];
    coast = 41;
    expect(look()).toEqual({ "amb/night-sea": 1 });
    coast = 0;
    nearby = [structure(UnitType.City, 0)];
    const town = look();
    expect(town["amb/night-city"]).toBe(1);
    expect(town["amb/city"]).toBeUndefined();
    // A farm sleeps: its crickets are louder than itself.
    nearby = [structure(UnitType.Farm, 0)];
    const farm = look();
    expect(farm["amb/farm"]).toBeLessThan(farm["amb/night"]);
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

  it("softens somebody else's town, behind anything of mine", () => {
    nearby = [structure(UnitType.City, 0, false, FOE)];
    const theirs = look();
    expect(theirs["amb/city"]).toBeCloseTo(0.5);
    expect(theirs["amb/land"]).toBeGreaterThan(0.7);
    nearby.push(
      structure(UnitType.City, 8),
      structure(UnitType.Port, 2, false, FOE),
      structure(UnitType.Farm, 9),
    );
    const level = look();
    expect(level["amb/city"]).toBeGreaterThan(0.4);
    expect(level["amb/farm"]).toBeGreaterThan(0);
    expect(level["amb/port"]).toBeUndefined();
    // From a little higher up, nothing of theirs at all.
    nearby = [structure(UnitType.City, 0, false, FOE)];
    zoom = 4.5;
    expect(look()["amb/city"]).toBeUndefined();
  });

  it("hears a building site as one, not as the place it will be", () => {
    nearby = [structure(UnitType.City, 0, true)];
    expect(look()["amb/works"]).toBe(1);
    expect(look()["amb/city"]).toBeUndefined();
  });

  it("leans over what goes by, but never gives a submarine away", () => {
    nearby = [structure(UnitType.Train, 0)];
    expect(look()["amb/train"]).toBe(1);
    nearby = [structure(UnitType.Submarine, 0)];
    expect(look()["amb/deep"]).toBe(1);
    nearby = [structure(UnitType.Submarine, 0, false, FOE)];
    expect(look()["amb/deep"]).toBeUndefined();
  });

  it("hears the wood, the falls or the reef it stays over", () => {
    const wood = {
      kind: "tree",
      name: "nature.plant.oak",
      state: null,
    } as const;
    wild = { ...wood, wood: "nature.wood.atlantic" };
    expect(look()["amb/woods"]).toBeUndefined();
    expect(look()["amb/woods"]).toBeCloseTo(0.8);
    wild = { ...wood, kind: "sight", name: "nature.sight.niagara", wood: null };
    look();
    const falls = look();
    expect(falls["amb/falls"]).toBeCloseTo(0.8);
    expect(falls["amb/woods"]).toBeUndefined();
    // What was built there comes first.
    nearby = [structure(UnitType.City, 0)];
    expect(look()["amb/falls"]).toBeUndefined();
  });

  it("needs the ground to be near", () => {
    nearby = [structure(UnitType.City, 0)];
    zoom = 2.4;
    expect(look()["amb/city"]).toBeUndefined();
  });

  it("lets the rain fall over the country, on its side", () => {
    const dry = look()["amb/land"];
    sky = { rain: 1, snow: 0, storm: 0, lean: -0.6 };
    const wet = look();
    expect(wet["amb/rain"]).toBe(1);
    expect(wet["amb/storm"]).toBeUndefined();
    expect(wet["amb/land"]).toBeLessThan(dry / 2);
    expect(heard.beds.get("amb/rain")!.pan).toBeLessThan(0);
    sky = null;
    expect(look()).toEqual({ "amb/land": dry });
  });

  it("hears a storm instead of its own rain", () => {
    sky = { rain: 0.5, snow: 0, storm: 0.5, lean: 0 };
    const under = look();
    expect(under["amb/storm"]).toBeGreaterThan(0.6);
    expect(under["amb/rain"]).toBeUndefined();
  });

  it("only softens the country under snow", () => {
    const dry = look()["amb/land"];
    sky = { rain: 0, snow: 1, storm: 0, lean: 0 };
    const white = look();
    expect(Object.keys(white).sort()).toEqual(["amb/land", "amb/snow"]);
    expect(white["amb/land"]).toBeLessThan(dry);
  });

  it("hears a season's storm gather, rage and go, in its own voice", () => {
    const storm = (kind: WorldEventKind) => ({
      id: 1,
      kind,
      region: 0,
      tile: 100_500,
      radius: 40,
      warnAt: ticks - 50,
      startAt: ticks + 50,
      endAt: ticks + 650,
    });
    const from = ticks;
    events = [storm(WorldEventKind.Hurricane)];
    expect(look()["amb/storm"]).toBeCloseTo(0.5);
    ticks = from + 60;
    expect(look()["amb/storm"]).toBe(1);
    expect(heard.beds.get("amb/storm")!.pan).toBeCloseTo(0.15);
    // It passes far from my land.
    myLand = false;
    expect(look()["amb/storm"]).toBeCloseTo(MURMUR);
    myLand = true;
    events = [];
    expect(look()["amb/storm"]).toBeUndefined();
    ticks = from;
    events = [storm(WorldEventKind.Sandstorm)];
    ticks = from + 60;
    expect(look()["amb/desert"]).toBe(1);
    // They cover the ground: the birds go on over them.
    events = [storm(WorldEventKind.Locusts)];
    expect(look()).toEqual({ "amb/land": 1, "amb/locusts": 0.5 });
    // Not a storm: its fire is heard elsewhere (BurningGroundController).
    events = [storm(WorldEventKind.ForestFire)];
    expect(look()["amb/storm"]).toBeUndefined();
  });

  it("hears the water of a flood for as long as it stays", () => {
    const dry = look();
    events = [
      {
        id: 1,
        kind: WorldEventKind.Flood,
        region: 0,
        tile: 100_500,
        radius: 60,
        warnAt: ticks - 50,
        startAt: ticks,
        endAt: ticks + 900,
      },
    ];
    // The birds go on over it.
    expect(look()).toEqual({ ...dry, "amb/flood": 1 });
    ticks += 890;
    expect(look()["amb/flood"]).toBe(1);
    myLand = false;
    expect(look()["amb/flood"]).toBeCloseTo(MURMUR);
    events = [];
    expect(look()["amb/flood"]).toBeUndefined();
  });

  it("hears the rivers a monsoon brings over their banks", () => {
    // A year later: the first one has no monsoon.
    [left, top] = [710, 168];
    expect(look()["amb/flood"]).toBeUndefined();
    ticks += YEAR_TICKS;
    const flood = look()["amb/flood"];
    expect(flood).toBeGreaterThan(0.2);
    expect(flood).toBeLessThanOrEqual(1);
    // November: the water is gone.
    ticks += YEAR_TICKS / 3;
    expect(look()["amb/flood"]).toBeUndefined();
  });

  it("leaves the weather down there when the whole Earth is in view", () => {
    sky = { rain: 1, snow: 0, storm: 1, lean: 0 };
    zoom = 0.5;
    expect(look()).toEqual({ "amb/sky": 1 });
  });

  it("turns everything down when the game ends", () => {
    look();
    controller.dispose();
    for (const { level } of heard.beds.values()) expect(level).toBe(0);
  });
});
