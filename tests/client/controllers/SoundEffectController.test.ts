import {
  AllPlayers,
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import { EventBus } from "@sovnation/shared/EventBus";
import en from "../../../resources/lang/en.json";
import {
  NEWS,
  SoundEffectController,
  UNSEEN,
} from "../../../src/client/controllers/SoundEffectController";
import type { DangerKind } from "../../../src/client/hud/danger/DangerArt";
import { DangerEvent } from "../../../src/client/hud/danger/DangerWatch";
import type { Heard, Source } from "../../../src/client/sound/Ear";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import { VICTORY } from "../../../src/client/sovnation/FinaleTimes";
import { SendDeleteUnitIntentEvent } from "../../../src/client/Transport";
import { listenIn, stubEar } from "../../util/soundStubs";

/** The map is a line: a tile is its place on it. */
interface Fake {
  id: number;
  type: UnitType;
  owner: object;
  lastOwner?: { smallID(): number };
  tile: number;
  last: number;
  target?: number;
  prey?: number;
  active: boolean;
  reached: boolean;
  created: number;
  level: number;
  up: boolean;
  health: number;
  station: boolean;
  building: boolean;
  retreats?: boolean;
  /** Switched off by an EMP missile, taken or struck, until these ticks. */
  offUntil?: number;
  busyUntil?: number;
}

const ME = {
  smallID: () => 1,
  id: () => "me",
  isAlive: () => true,
  isPlayer: () => true,
  units: () => [],
};
const FOE = { ...ME, smallID: () => 2, id: () => "foe" };
const NOBODY = { isPlayer: () => false };

describe("SoundEffectController", () => {
  let eventBus: EventBus;
  let played: PlaySoundEffectEvent[];
  let tick: number;
  let units: Map<number, Fake>;
  let owners: Map<number, object>;
  let far: Set<number>;
  let distance: number | undefined;
  let catchingUp: boolean;
  let spawning: boolean;
  let land: { me: number; others: number[] };
  let seconds: number;
  let desk: ReturnType<typeof listenIn>;
  let controller: SoundEffectController;
  let ids: number;

  const off = (u: Fake) => (u.offUntil ?? 0) > tick;
  const busy = (u: Fake) => (u.busyUntil ?? 0) > tick;
  const view = (u: Fake) => ({
    id: () => u.id,
    type: () => u.type,
    owner: () => u.owner,
    tile: () => u.tile,
    lastTile: () => u.last,
    targetTile: () => u.target,
    targetUnitId: () => u.prey,
    isActive: () => u.active,
    reachedTarget: () => u.reached,
    createdAt: () => u.created,
    level: () => u.level,
    targetable: () => u.up,
    hasHealth: () => true,
    health: () => u.health,
    maxHealth: () => 100,
    hasTrainStation: () => u.station,
    isUnderConstruction: () => u.building || busy(u) || off(u),
    isConverting: () => busy(u) || off(u),
    isDisabled: () => off(u),
    warshipState: () => ({ state: u.retreats ? "retreating" : "patrolling" }),
  });

  /** One tick of the game: what changed in it, and its news. */
  const step = (changed: Fake[] = [], news: object = {}) => {
    tick++;
    game.updatesSinceLastTick = () => ({
      [GameUpdateType.Unit]: changed.map((u) => ({
        id: u.id,
        unitType: u.type,
        isActive: u.active,
        ownerID: (u.owner as typeof ME).smallID(),
        lastOwnerID: u.lastOwner?.smallID(),
        pos: u.tile,
      })),
      ...news,
    });
    controller.tick();
  };
  const cues = () => played.map((e) => e.effect);
  const drain = () => {
    const all = cues();
    played.length = 0;
    return all;
  };

  /** A unit that has been there for a while. */
  const old = (type: UnitType, more: Partial<Fake> = {}): Fake => {
    const u: Fake = {
      id: ++ids,
      type,
      owner: ME,
      tile: 100,
      last: 100,
      active: true,
      reached: false,
      created: -100,
      level: 1,
      up: true,
      health: 100,
      station: false,
      building: false,
      ...more,
    };
    units.set(u.id, u);
    const before = played.length;
    step([u]);
    played.length = before;
    return u;
  };
  /** One that appears in the next tick. */
  const appears = (type: UnitType, more: Partial<Fake> = {}): Fake => {
    const u: Fake = {
      id: ++ids,
      type,
      owner: ME,
      tile: 100,
      last: 100,
      active: true,
      reached: false,
      created: tick + 1,
      level: 1,
      up: true,
      health: 100,
      station: false,
      building: false,
      ...more,
    };
    units.set(u.id, u);
    step([u]);
    return u;
  };
  const gone = (u: Fake, more: Partial<Fake> = {}) => {
    Object.assign(u, { active: false }, more);
    step([u]);
  };

  const game: any = {
    ticks: () => tick,
    unit: (id: number) => {
      const u = units.get(id);
      return u && view(u);
    },
    myPlayer: () => ME,
    owner: (t: number) => owners.get(t) ?? NOBODY,
    ownerID: (t: number) => (owners.get(t) as typeof ME)?.smallID() ?? 0,
    x: (t: number) => t,
    y: () => 0,
    ref: (x: number) => x,
    isValidCoord: (x: number, y: number) => x >= 0 && y === 0,
    euclideanDistSquared: (a: number, b: number) => (a - b) ** 2,
    nearbyUnits: (t: number, reach: number, types: UnitType | UnitType[]) =>
      [...units.values()]
        .filter(
          (u) =>
            u.active &&
            [types].flat().includes(u.type) &&
            Math.abs(u.tile - t) <= reach,
        )
        .map((u) => ({ unit: view(u) })),
    isCatchingUp: () => catchingUp,
    inSpawnPhase: () => spawning,
    elapsedGameSeconds: () => seconds,
    gameOver: () => false,
    numLandTiles: () => 1000,
    numTilesWithFallout: () => 0,
    config: () => ({ percentageTilesOwnedToWin: () => 25 }),
    playerViews: () => [
      ME,
      ...land.others.map((n) => ({ numTilesOwned: () => n })),
    ],
    player: (id: string) => ({ type: () => id }),
  };
  (ME as any).numTilesOwned = () => land.me;

  beforeEach(() => {
    eventBus = new EventBus();
    played = [];
    eventBus.on(PlaySoundEffectEvent, (e) => played.push(e));
    tick = 0;
    ids = 0;
    units = new Map();
    // Where nearly everything here happens is my land.
    owners = new Map([[100, ME]]);
    far = new Set();
    distance = undefined;
    catchingUp = false;
    spawning = false;
    seconds = 0;
    land = { me: 1, others: [] };
    desk = listenIn();
    controller = new SoundEffectController(
      game,
      eventBus,
      stubEar((t): Heard | null =>
        far.has(t) ? null : { gain: 0.5, pan: -0.1, far: distance },
      ),
    );
    controller.init();
    step();
  });

  afterEach(() => {
    controller.dispose();
    desk.stop();
  });

  describe("what was already there", () => {
    it("is silent in a saved game, whatever its age", () => {
      const fresh = new SoundEffectController(game, eventBus, stubEar());
      const city = old(UnitType.City);
      city.created = tick;
      game.updatesSinceLastTick = () => ({
        [GameUpdateType.Unit]: [{ id: city.id }],
      });
      fresh.tick();
      expect(drain()).toEqual([]);
    });

    it("is silent while the past goes by", () => {
      catchingUp = true;
      appears(UnitType.City);
      expect(drain()).toEqual([]);
    });
  });

  describe("a merchant that is taken", () => {
    const taken = (by: typeof ME, more: Partial<Fake> = {}): Fake => {
      const ship = old(UnitType.TradeShip, { owner: FOE, ...more });
      Object.assign(ship, { lastOwner: ship.owner, owner: by });
      step([ship]);
      return ship;
    };

    it("strikes its colours, once, wherever I look", () => {
      far.add(7);
      const ship = taken(ME);
      step([ship]);
      expect(drain()).toEqual(["war/prize"]);
      for (let i = 0; i < 8; i++) step();
      taken(ME, { tile: 7, type: UnitType.CargoPlane });
      expect(drain()).toEqual([]);
    });

    it("is a murmur between others", () => {
      taken({ ...FOE, smallID: () => 3 });
      expect(played.map((e) => [e.effect, e.options?.others])).toEqual([
        ["war/prize", true],
      ]);
    });

    it("was warned by one shot across its bow", () => {
      const merchant = old(UnitType.TradeShip, { owner: FOE, tile: 120 });
      const ship = old(UnitType.Warship, { prey: merchant.id });
      appears(UnitType.Shell);
      expect(drain()).toEqual(["war/warning-shot"]);
      ship.prey = undefined;
      step([ship]);
      appears(UnitType.Shell);
      expect(drain()).toEqual(["war/shell"]);
    });
  });

  describe("what I build", () => {
    it("has a sound for each place and each unit, for me alone", () => {
      const types: [UnitType, string][] = [
        [UnitType.City, "build/city"],
        [UnitType.Farm, "build/farm"],
        [UnitType.Port, "build/port"],
        [UnitType.Factory, "build/factory"],
        [UnitType.Airport, "build/airport"],
        [UnitType.DefensePost, "build/post"],
        [UnitType.SAMLauncher, "build/sam"],
        [UnitType.MissileSilo, "build/silo"],
        [UnitType.CoastalBattery, "build/battery"],
        [UnitType.OilWell, "build/oil"],
        [UnitType.GasField, "build/gas"],
        [UnitType.GoldMine, "build/gold"],
        [UnitType.GrainFields, "build/grain"],
        [UnitType.UraniumMine, "build/uranium"],
        [UnitType.Plantation, "build/plantation"],
        [UnitType.Fishery, "build/fishery"],
        [UnitType.RareEarthMine, "build/rare-earth"],
        [UnitType.LumberCamp, "build/lumber"],
        [UnitType.MilitaryBridge, "bridge/laid"],
        [UnitType.Warship, "build/warship"],
        [UnitType.AircraftCarrier, "build/carrier"],
        [UnitType.Submarine, "build/submarine"],
        [UnitType.Bomber, "build/bomber"],
        [UnitType.TransportShip, "order/boat"],
        [UnitType.TransportPlane, "order/plane"],
      ];
      for (const [type, cue] of types) {
        appears(type, { owner: FOE });
        expect(drain()).toEqual([]);
        appears(type);
        expect(drain()).toEqual([cue]);
      }
      expect(new Set(types.map(([, cue]) => cue)).size).toBe(types.length);
    });

    it("says when it is finished, better, or on the railway", () => {
      const port = old(UnitType.Port, { building: true });
      port.building = false;
      step([port]);
      expect(drain()).toEqual(["build/done"]);
      port.level = 2;
      step([port]);
      expect(drain()).toEqual(["build/upgrade"]);
      port.station = true;
      step([port]);
      expect(drain()).toEqual(["build/station"]);
      step([port]);
      expect(drain()).toEqual([]);
    });

    it("goes up behind its scaffolding at each new stage, once", () => {
      const city = old(UnitType.City);
      const heard = [];
      for (let level = 2; level <= 8; level++) {
        city.level = level;
        step([city]);
        heard.push(...drain());
        for (let i = 0; i < 4; i++) step();
      }
      const grows = "build/town-grows";
      expect(heard).toEqual([
        ...[grows, "build/stage-2", grows, grows],
        ...["build/stage-3", grows, grows],
      ]);
      const port = old(UnitType.Port, { level: 2 });
      port.level = 7;
      step([port]);
      expect(drain()).toEqual(["build/stage-3"]);
    });

    it("hears a ship leave the line to be mended", () => {
      const ship = old(UnitType.Warship);
      ship.retreats = true;
      step([ship]);
      step([ship]);
      expect(drain()).toEqual(["order/repair"]);
      const theirs = old(UnitType.Warship, { owner: FOE });
      theirs.retreats = true;
      step([theirs]);
      expect(drain()).toEqual([]);
    });

    it("is finished however little time it took", () => {
      const city = appears(UnitType.City, { building: true });
      drain();
      for (let i = 0; i < 18; i++) step();
      city.building = false;
      step([city]);
      expect(drain()).toEqual(["build/town"]);
    });

    it("sets a city's houses down one by one", () => {
      const city = old(UnitType.City, { building: true });
      city.building = false;
      step([city]);
      expect(drain()).toEqual(["build/town"]);
      city.level = 2;
      step([city]);
      expect(drain()).toEqual(["build/town-grows"]);
      city.station = true;
      step([city]);
      expect(drain()).toEqual(["build/station"]);
      step([city]);
      expect(drain()).toEqual([]);
    });

    it("hears one station when several open at once", () => {
      const cities = [old(UnitType.City), old(UnitType.City)];
      for (const c of cities) c.station = true;
      step(cities);
      expect(drain()).toEqual(["build/station"]);
    });

    it("tells a place taken, lost, destroyed and pulled down", () => {
      const theirs = old(UnitType.City, { owner: FOE });
      theirs.owner = ME;
      step([theirs]);
      expect(drain()).toEqual(["build/captured"]);
      tick += 20;
      theirs.owner = FOE;
      step([theirs]);
      expect(drain()).toEqual(["build/lost"]);
      gone(theirs);
      expect(drain()).toEqual(["build/destroyed", "build/rubble"]);
      tick += 20;
      const mine = old(UnitType.Farm);
      eventBus.emit(new SendDeleteUnitIntentEvent(mine.id));
      gone(mine);
      expect(drain()).toEqual(["build/sell"]);
    });
  });

  describe("at sea", () => {
    it("ends each ship its own way", () => {
      gone(old(UnitType.Warship));
      gone(old(UnitType.Submarine));
      gone(old(UnitType.AircraftCarrier));
      expect(drain()).toEqual([
        "war/warship-lost",
        "war/sub-lost",
        "war/carrier-lost",
      ]);
    });

    it("hears nothing of what is out of view, mine or theirs", () => {
      far.add(900);
      for (const owner of [ME, FOE]) {
        gone(old(UnitType.Warship, { owner, tile: 900 }));
        gone(old(UnitType.AircraftCarrier, { owner, tile: 900 }));
        gone(old(UnitType.City, { owner, tile: 900 }));
      }
      expect(drain()).toEqual([]);
    });

    it("answers what I order, even from another coast", () => {
      far.add(900);
      appears(UnitType.TransportShip, { tile: 900, target: 100 });
      appears(UnitType.AtomBomb, { tile: 900, target: 100 });
      expect(played.map((e) => e.options?.gain)).toEqual([0.45, 0.45]);
      expect(drain()).toEqual(["order/boat", "war/atom-launch"]);
      appears(UnitType.AtomBomb, { tile: 900, target: 100, owner: FOE });
      expect(drain()).toEqual([]);
    });

    it("hears my ship hit, and a submarine come up and go down", () => {
      const ship = old(UnitType.Warship);
      const at = (health: number) => {
        ship.health = health;
        tick += 60;
        step([ship]);
        return drain();
      };
      expect(at(95)).toEqual(["war/ship-hit"]);
      // Not every shell: each quarter of its hull.
      expect(at(80)).toEqual([]);
      expect(at(74)).toEqual(["war/ship-hit"]);
      expect(at(60)).toEqual([]);
      expect(at(40)).toEqual(["war/ship-hit"]);
      const sub = old(UnitType.Submarine);
      sub.up = false;
      step([sub]);
      sub.up = true;
      step([sub]);
      expect(drain()).toEqual(["war/dive", "war/surface"]);
    });

    it("tells a coastal gun from a ship's, and where a shell falls", () => {
      const shot = appears(UnitType.Shell);
      expect(drain()).toEqual(["war/shell"]);
      gone(shot, { reached: true });
      expect(drain()).toEqual(["war/shell-hit"]);
      old(UnitType.CoastalBattery, { tile: 200 });
      appears(UnitType.Shell, { tile: 201 });
      expect(drain()).toEqual(["war/battery-shell"]);
    });

    it("tells a landing under fire from a quiet beach and from a wreck", () => {
      owners.set(500, { isPlayer: () => true });
      const boat = () => old(UnitType.TransportShip, { target: 500 });
      const landing = boat();
      gone(landing, { tile: 499 });
      expect(drain()).toEqual(["war/landing"]);
      gone(boat(), { tile: 300 });
      expect(drain()).toEqual(["war/ship-sinks"]);
      owners.set(500, ME);
      gone(old(UnitType.TransportShip, { target: 600 }), { tile: 600 });
      expect(drain()).toEqual(["war/beach"]);
    });
  });

  describe("in the air", () => {
    it("tells a fighter off a deck from one off the ground", () => {
      old(UnitType.AircraftCarrier, { tile: 300 });
      appears(UnitType.FighterJet, { tile: 302 });
      appears(UnitType.FighterJet, { tile: 100 });
      expect(drain()).toEqual(["war/catapult", "war/jet-off"]);
    });

    it("hears bursts when a fighter is on something", () => {
      const prey = old(UnitType.Bomber, { owner: FOE, tile: 110 });
      const jet = old(UnitType.FighterJet, { prey: prey.id });
      for (let i = 0; i < 24; i++) step([jet]);
      const near = drain();
      expect(new Set(near)).toEqual(new Set(["war/gun-burst"]));
      expect(near.length).toBeGreaterThan(1);
      expect(near.length).toBeLessThanOrEqual(5);
      prey.tile = 400;
      for (let i = 0; i < 24; i++) step([jet]);
      expect(drain()).toEqual([]);
    });

    it("brings each plane down its own way, unless it was in its hangar", () => {
      gone(old(UnitType.FighterJet));
      gone(old(UnitType.Bomber));
      expect(drain()).toEqual(["war/plane-falls", "war/bomber-falls"]);
      gone(old(UnitType.Bomber, { up: false }));
      expect(drain()).toEqual([]);
      gone(old(UnitType.TransportPlane, { target: 500 }), { tile: 300 });
      expect(drain()).toEqual(["war/bomber-falls"]);
    });

    it("fills the sky once for a wave of drops, and only opens the others", () => {
      const drop = (tile: number) =>
        gone(old(UnitType.TransportPlane, { target: tile }), { tile });
      drop(500);
      drop(510);
      drop(700);
      expect(drain()).toEqual(["war/airdrop", "war/paradrop", "war/airdrop"]);
      tick += 60;
      drop(500);
      expect(drain()).toEqual(["war/airdrop"]);
    });
  });

  describe("bombs", () => {
    it("launches each its own way, with what follows ready on time", () => {
      appears(UnitType.HydrogenBomb, { target: 5000 });
      expect(drain()).toEqual(["war/hydrogen-launch"]);
      expect(desk.preloaded).toEqual(["war/omen-hydrogen", "war/hydrogen-hit"]);
    });

    it("leaves its silence alone: what falls with it isn't heard apart", () => {
      const bomb = appears(UnitType.AtomBomb, { target: 100, tile: 60 });
      const [port, city] = [old(UnitType.Port), old(UnitType.City)];
      drain();
      port.active = false;
      Object.assign(bomb, { active: false, reached: true, tile: 100 });
      step([port, bomb]);
      expect(drain()).toEqual(["war/atom-hit"]);
      city.active = false;
      step([city]);
      expect(drain()).toEqual(["build/destroyed", "build/rubble"]);
    });

    it("starts the omen so that it ends with the blow", () => {
      const bomb = appears(UnitType.AtomBomb, { target: 200, tile: 100 });
      drain();
      // Four tiles a tick, a hundred to go: 2.5 s, of an omen of 2.6.
      let blow = 0;
      let omen: PlaySoundEffectEvent | undefined;
      while (bomb.tile < 200) {
        bomb.last = bomb.tile;
        bomb.tile += 4;
        step([bomb]);
        omen ??= played.find((e) => e.effect === "war/omen-atom");
        if (omen) blow++;
      }
      expect(omen).toBeDefined();
      const heardFor = 2.6 - (omen!.options?.from ?? 0);
      expect(heardFor).toBeCloseTo((blow - 1) / 10, 1);
      drain();
      gone(bomb, { reached: true });
      expect(drain()).toEqual(["war/atom-hit"]);
    });

    it("says nothing of a bomb already falling when it is noticed", () => {
      const bomb = appears(UnitType.AtomBomb, { target: 110, tile: 100 });
      drain();
      bomb.last = 100;
      bomb.tile = 104;
      step([bomb]);
      expect(drain()).toEqual([]);
    });

    it("hears the stick of a bomber where it falls, not a launch", () => {
      appears(UnitType.CruiseMissile, { target: 100, tile: 100 });
      expect(drain()).toEqual(["war/bomb-stick"]);
      appears(UnitType.CruiseMissile, { target: 400, tile: 100 });
      expect(drain()).toEqual(["war/sea-launch"]);
    });

    it("opens a MIRV for whoever watches the land it is meant for", () => {
      far.add(900);
      gone(old(UnitType.MIRV, { owner: FOE, tile: 900, target: 100 }));
      expect(drain()).toEqual(["war/mirv-opens"]);
      far.add(100);
      gone(old(UnitType.MIRV, { owner: FOE, tile: 900, target: 100 }));
      expect(drain()).toEqual([]);
    });

    it("opens a MIRV, then its lances, then the end of all of them", () => {
      gone(old(UnitType.MIRV));
      expect(drain()).toEqual(["war/mirv-opens"]);
      const heads = Array.from({ length: 12 }, () =>
        old(UnitType.MIRVWarhead, { owner: FOE }),
      );
      for (const h of heads) gone(h, { reached: true });
      const lances = drain();
      expect(new Set(lances)).toEqual(new Set(["war/mirv-lance"]));
      expect(lances).toHaveLength(6);
      for (let i = 0; i < 5; i++) step();
      expect(drain()).toEqual([]);
      step();
      expect(drain()).toEqual(["war/mirv-end"]);
      for (let i = 0; i < 20; i++) step();
      expect(drain()).toEqual([]);
    });

    it("has no great end for a raid that was shot down", () => {
      const heads = Array.from({ length: 12 }, () => old(UnitType.MIRVWarhead));
      heads.forEach((h, i) => gone(h, { reached: i < 4 }));
      for (let i = 0; i < 20; i++) step();
      const all = drain();
      expect(all).toContain("war/intercept");
      expect(all).not.toContain("war/mirv-end");
    });

    it("knows a bomb that was stopped", () => {
      gone(old(UnitType.AtomBomb, { target: 900 }));
      expect(drain()).toEqual(["war/intercept"]);
    });

    it("is silent on the other side of the Earth", () => {
      far.add(900);
      gone(old(UnitType.HydrogenBomb, { owner: FOE, tile: 900 }), {
        reached: true,
      });
      const heads = Array.from({ length: 12 }, () =>
        old(UnitType.MIRVWarhead, { owner: FOE, tile: 900 }),
      );
      for (const h of heads) gone(h, { reached: true });
      for (let i = 0; i < 20; i++) step();
      expect(drain()).toEqual([]);
    });
  });

  describe("a military bridge", () => {
    /** From my bank (100) to theirs (110). */
    const bridge = (more: Partial<Fake> = {}) => {
      owners.set(100, ME).set(110, FOE);
      return old(UnitType.MilitaryBridge, { target: 110, ...more });
    };

    it("opens for both banks, whoever built it", () => {
      for (const owner of [ME, FOE]) {
        const b = bridge({ owner, building: true });
        b.building = false;
        step([b]);
        expect(drain()).toEqual(["bridge/open"]);
        for (let i = 0; i < 10; i++) step();
      }
    });

    it("shuts and reopens, by an EMP missile or by a strike", () => {
      for (const [end, cue] of [
        ["offUntil", "bridge/shut"],
        ["busyUntil", "bridge/struck"],
      ] as const) {
        const b = bridge();
        b[end] = tick + 12;
        step([b]);
        expect(drain()).toEqual([cue]);
        for (let i = 0; i < 10; i++) step();
        expect(drain()).toEqual([]);
        step();
        expect(drain()).toEqual(["bridge/reopen"]);
        step([b]);
        expect(drain()).toEqual([]);
      }
    });

    it("breaks at once, but after the blast of a great bomb", () => {
      gone(bridge());
      expect(drain()).toEqual(["bridge/broken"]);

      const b = bridge();
      const bomb = old(UnitType.AtomBomb, { target: 105, owner: FOE });
      Object.assign(b, { active: false });
      Object.assign(bomb, { active: false, reached: true });
      step([b, bomb]);
      expect(drain()).toEqual(["war/atom-hit"]);
      for (let i = 0; i < 8; i++) step();
      expect(drain()).toEqual([]);
      step();
      expect(drain()).toEqual(["bridge/broken"]);
      for (let i = 0; i < 20; i++) step();
      expect(drain()).toEqual([]);
    });

    it("changes hands as any building does", () => {
      const b = bridge();
      b.owner = FOE;
      // Out of service while it is taken over: that isn't a blow.
      b.busyUntil = tick + 50;
      step([b]);
      expect(drain()).toEqual(["build/lost"]);
    });

    it("is drawn back by whoever pulls it down", () => {
      const b = bridge();
      eventBus.emit(new SendDeleteUnitIntentEvent(b.id));
      gone(b);
      expect(drain()).toEqual(["bridge/pulled"]);
    });

    it("sounds the alarm of whom it is thrown at", () => {
      step([], {
        [GameUpdateType.DisplayEvent]: [
          {
            playerID: 1,
            message: "events_display.bridge_toward_you",
            messageType: MessageType.UNDER_ATTACK,
          },
        ],
      });
      expect(drain()).toEqual(["alert/bridge"]);
    });
  });

  describe("an EMP missile", () => {
    /** The missile lands on `there`, which goes out for `ticks`. */
    const hits = (there: Fake, ticks: number, owner: object = FOE) => {
      const m = appears(UnitType.EmpMissile, {
        owner,
        tile: there.tile - 50,
        target: there.tile,
      });
      drain();
      if (ticks > 0) there.offUntil = tick + 1 + ticks;
      Object.assign(m, { active: false, reached: true, tile: there.tile });
      step([m, there]);
    };

    it("leaves, lands and switches the building off in the same moment", () => {
      const port = old(UnitType.Port, { owner: FOE });
      appears(UnitType.EmpMissile, { target: 100, tile: 60 });
      expect(drain()).toEqual(["war/emp-launch"]);
      hits(port, 300, ME);
      expect(drain()).toEqual(["war/emp-hit", "build/off"]);
    });

    it("lights up again by itself, once, without an update", () => {
      const port = old(UnitType.Port);
      hits(port, 20);
      drain();
      for (let i = 0; i < 19; i++) step();
      expect(drain()).toEqual([]);
      step();
      expect(drain()).toEqual(["build/on"]);
      step([port]);
      expect(drain()).toEqual([]);
    });

    it("stays dark when it was taken or struck meanwhile", () => {
      const port = old(UnitType.Port);
      hits(port, 20);
      port.busyUntil = tick + 200;
      drain();
      for (let i = 0; i < 40; i++) step();
      expect(drain()).toEqual([]);
    });

    it("is announced where it falls, as long as its shadow is drawn", () => {
      const m = appears(UnitType.EmpMissile, {
        tile: 60,
        last: 60,
        target: 100,
      });
      drain();
      // 2 tiles a tick: 16 ticks before the end.
      for (let at = 62; at <= 72; at += 2) {
        Object.assign(m, { last: at - 2, tile: at });
        step([m]);
      }
      expect(cues()).toEqual(["war/omen-emp"]);
      expect(played[0].options?.from ?? 0).toBeLessThan(0.3);
    });

    it("only thuds on a building that is sheltered", () => {
      hits(old(UnitType.Port), 0);
      expect(drain()).toEqual(["war/emp-hit"]);
    });

    it("is stopped with a sound of its own, and says nothing of what it did", () => {
      const m = appears(UnitType.EmpMissile, { owner: FOE, target: 300 });
      drain();
      m.active = false;
      step([m]);
      expect(drain()).toEqual(["war/emp-stopped"]);
    });

    it("is news when it hits me out of view, and not in view", () => {
      const news = {
        [GameUpdateType.DisplayEvent]: [
          {
            playerID: 1,
            message: "events_display.emp_missile_hit",
            focusTile: 700,
          },
        ],
      };
      step([], news);
      expect(drain()).toEqual([]);
      far.add(700);
      step([], news);
      expect(drain()).toEqual(["alert/bad-news"]);
    });

    it("isn't a building site when it comes back", () => {
      const port = old(UnitType.Port);
      hits(port, 5);
      for (let i = 0; i < 8; i++) step();
      drain();
      step([port]);
      expect(drain()).toEqual([]);
    });
  });

  describe("what happens between others", () => {
    /** Far from everything I have. */
    const THERE = 5000;
    const theirs = (type: UnitType, more: Partial<Fake> = {}) =>
      old(type, { owner: FOE, tile: THERE, target: THERE, ...more });
    const gains = () => played.map((e) => e.options?.gain);

    it("is a murmur, and the same thing done to me is heard in full", () => {
      gone(theirs(UnitType.Warship));
      expect(gains()).toEqual([0.1]);
      expect(played[0].options?.others).toBe(true);
      played.length = 0;
      // Beside a ship of mine, sunk by me, then mine.
      const ship = old(UnitType.Warship, { tile: THERE + 10 });
      gone(theirs(UnitType.Warship));
      ship.active = false;
      const sunk = theirs(UnitType.Warship);
      sunk.active = false;
      step([sunk], { [GameUpdateType.Kill]: [{ unit: sunk.id, by: 1 }] });
      gone(old(UnitType.Warship, { tile: THERE }));
      expect(gains()).toEqual([0.5, 0.6, 0.6]);
      expect(played.some((e) => e.options?.others)).toBe(false);
    });

    it("keeps a great loss lower still", () => {
      gone(theirs(UnitType.AircraftCarrier));
      expect(gains()).toEqual([0.05]);
    });

    it("is one dull blow a minute of all their nuclear weapons", () => {
      for (const type of [UnitType.AtomBomb, UnitType.HydrogenBomb]) {
        appears(type, { owner: FOE, tile: THERE - 200, target: THERE });
      }
      expect(drain()).toEqual([]);
      const bomb = (type: UnitType) =>
        gone(theirs(type), { reached: true, tile: THERE });
      bomb(UnitType.AtomBomb);
      expect(played[0].effect).toBe("war/atom-hit");
      expect(played[0].options?.gain).toBeLessThan(0.1);
      expect(played[0].options?.far).toBeGreaterThan(0.8);
      expect(played[0].options?.others).toBe(true);
      bomb(UnitType.AtomBomb);
      bomb(UnitType.HydrogenBomb);
      tick += 590;
      bomb(UnitType.AtomBomb);
      expect(played).toHaveLength(1);
      tick += 10;
      bomb(UnitType.HydrogenBomb);
      expect(cues()).toEqual(["war/atom-hit", "war/hydrogen-hit"]);
    });

    it("hears of a MIRV between others the end alone", () => {
      gone(theirs(UnitType.MIRV));
      const heads = Array.from({ length: 12 }, () =>
        theirs(UnitType.MIRVWarhead),
      );
      for (const h of heads) gone(h, { reached: true });
      for (let i = 0; i < 20; i++) step();
      expect(cues()).toEqual(["war/mirv-end"]);
      expect(played[0].options?.gain).toBeLessThan(0.1);
    });

    it("hears in full the bomb whose blast reaches my land or my ship", () => {
      owners.set(THERE + 30, ME);
      gone(theirs(UnitType.AtomBomb), { reached: true });
      owners.delete(THERE + 30);
      old(UnitType.Submarine, { tile: THERE - 30 });
      gone(theirs(UnitType.AtomBomb), { reached: true });
      expect(gains()).toEqual([0.5, 0.5]);
    });

    it("tightens the air only over what is mine, or where I aim", () => {
      const falls = (owner: object, target: number) => {
        const m = appears(UnitType.EmpMissile, {
          owner,
          tile: target - 40,
          last: target - 40,
          target,
        });
        drain();
        for (let at = target - 38; at < target - 20; at += 2) {
          Object.assign(m, { last: at - 2, tile: at });
          step([m]);
        }
        return drain();
      };
      expect(falls(FOE, THERE)).toEqual([]);
      expect(falls(ME, THERE)).toEqual(["war/omen-emp"]);
      expect(falls(FOE, 100)).toEqual(["war/omen-emp"]);
    });

    it("hides nothing of what I lose, nor takes its turn", () => {
      const [bomb, city, port] = [
        theirs(UnitType.AtomBomb),
        theirs(UnitType.City),
        old(UnitType.Port),
      ];
      Object.assign(bomb, { active: false, reached: true });
      city.active = port.active = false;
      step([bomb, city, port]);
      expect(drain()).toEqual([
        "war/atom-hit",
        "build/destroyed",
        "build/rubble",
      ]);
      expect(played.every((e) => e.options?.others)).toBe(true);
      gone(theirs(UnitType.Shell), { reached: true });
      gone(old(UnitType.Shell), { reached: true });
      expect(drain()).toEqual(["war/shell-hit", "war/shell-hit"]);
    });

    it("knows a landing on my beach, though the beach is lost by then", () => {
      const boat = theirs(UnitType.TransportShip, { tile: 90, target: 100 });
      step([boat]);
      owners.set(100, FOE);
      gone(boat, { tile: 100 });
      expect(gains()).toEqual([0.5]);
      played.length = 0;
      owners.set(THERE, { ...FOE, smallID: () => 3 });
      gone(theirs(UnitType.TransportShip));
      expect(cues()).toEqual(["war/landing"]);
      expect(gains()).toEqual([0.1]);
    });

    it("murmurs an event of the world that touches nothing of mine", () => {
      const strikes = () =>
        step([], {
          [GameUpdateType.WorldEvent]: [
            {
              phase: WorldEventPhase.Strike,
              kind: WorldEventKind.Volcano,
              tile: THERE,
              radius: 9,
            },
          ],
        });
      strikes();
      owners.set(THERE + 12, ME);
      strikes();
      expect(cues()).toEqual(["world/volcano", "world/volcano"]);
      expect(gains()).toEqual([0.1, 0.5]);
    });
  });

  it("doesn't look at goods on their way", () => {
    const train = old(UnitType.Train);
    const ship = old(UnitType.TradeShip, { owner: FOE });
    const looked = vi.spyOn(game, "unit");
    step([train, ship]);
    expect(looked).not.toHaveBeenCalled();
    ship.active = false;
    step([ship]);
    expect(looked).toHaveBeenCalledTimes(1);
  });

  describe("in the distance", () => {
    const bomb = () =>
      gone(old(UnitType.HydrogenBomb, { owner: FOE }), { reached: true });

    it("says how far, and lets one thunder die before another", () => {
      distance = 0.6;
      bomb();
      bomb();
      expect(played.map((e) => e.options?.far)).toEqual([0.6]);
      tick += 15;
      bomb();
      expect(played).toHaveLength(2);
    });

    it("never skips one in view", () => {
      bomb();
      bomb();
      expect(played).toHaveLength(2);
    });
  });

  describe("news", () => {
    const event = (message: string, playerID = 1) =>
      step([], {
        [GameUpdateType.DisplayEvent]: [
          { playerID, message: `events_display.${message}` },
        ],
      });
    const danger = (kind: DangerKind, said?: string, side = 0) =>
      eventBus.emit(
        new DangerEvent(
          {
            kind,
            by: null,
            place: null,
            from: null,
            said: said && `events_display.${said}`,
          },
          side,
        ),
      );

    it.each<[DangerKind, string | undefined, string]>([
      ["attack", undefined, "alert/attacked"],
      ["landing", "naval_invasion_inbound", "alert/landing"],
      ["landing", "landing_incoming", "alert/landing"],
      ["strike", "bombers_incoming", "alert/air-raid"],
      ["strike", "salvo_incoming", "alert/salvo"],
      ["airborne", "assault_incoming", "alert/airborne"],
      ["nuke", "atom_bomb_inbound", "alert/nuclear-atom"],
      ["nuke", "hydrogen_bomb_inbound", "alert/nuclear-hydrogen"],
      ["mirv", "mirv_inbound_alarm", "alert/nuclear-mirv"],
      ["fleet", "port_blockaded", "alert/blockade"],
      ["fleet", "enemy_carrier_near", "alert/carrier-near"],
      ["betrayal", undefined, "state/betrayed"],
      ["attack", "mercenaries_on_you", "alert/mercenaries"],
    ])("sounds a %s (%s) as it lights up", (kind, said, cue) => {
      if (said) {
        // The engine still says it under that name.
        const texts = en.events_display as Record<string, string>;
        expect(texts[said]).toBeTruthy();
      }
      step();
      danger(kind, said);
      expect(drain()).toEqual([cue]);
      // The message itself says nothing more.
      if (said) event(said);
      expect(drain()).toEqual([]);
    });

    it("sounds it from the side it lights, never all in one ear", () => {
      step();
      danger("attack", undefined, -1);
      danger("landing", undefined, 0.5);
      expect(played.map((e) => e.options?.pan)).toEqual([-0.6, 0.3]);
    });

    it("lets the dangers of a saved game be", () => {
      const fresh = new SoundEffectController(game, eventBus, stubEar());
      controller.dispose();
      fresh.init();
      danger("nuke");
      expect(drain()).toEqual([]);
      fresh.dispose();
    });

    it("tells a friend's country from a nation's and a tribe's", () => {
      const conquest = (conquerorId: string, conqueredId: PlayerType) =>
        step([], {
          [GameUpdateType.ConquestEvent]: [{ conquerorId, conqueredId }],
        });
      conquest("me", PlayerType.Human);
      conquest("me", PlayerType.Nation);
      conquest("me", PlayerType.Bot);
      conquest("foe", PlayerType.Human);
      expect(drain()).toEqual([
        "state/person-falls",
        "state/nation-falls",
        "state/gold",
      ]);
    });

    it("opens the game when everyone has chosen a place, once", () => {
      spawning = true;
      step();
      spawning = false;
      step([], { [GameUpdateType.SpawnPhaseEnd]: [{ startTick: 10 }] });
      step([], { [GameUpdateType.SpawnPhaseEnd]: [{ startTick: 10 }] });
      expect(drain()).toEqual(["state/game-start"]);
    });

    const world = (phase: WorldEventPhase, kind: WorldEventKind) =>
      step([], {
        [GameUpdateType.WorldEvent]: [{ phase, kind, tile: 700, radius: 9 }],
      });

    it("plays an event of the world where it strikes, and no more", () => {
      owners.set(705, ME);
      // The news says the rest, to those it touches (EventsDisplay).
      world(WorldEventPhase.Warning, WorldEventKind.Volcano);
      expect(drain()).toEqual([]);
      world(WorldEventPhase.Strike, WorldEventKind.Volcano);
      expect(drain()).toEqual(["world/volcano"]);
      far.add(700);
      world(WorldEventPhase.Strike, WorldEventKind.Volcano);
      world(WorldEventPhase.End, WorldEventKind.Volcano);
      expect(drain()).toEqual([]);
    });

    it("hears a volcano from afar, a storm of the season only in view", () => {
      const asked: Source[] = [];
      const ear = stubEar();
      const listens = new SoundEffectController(game, eventBus, {
        ...ear,
        at: (tile: number, source: Source) => {
          asked.push(source);
          return ear.at(tile, source);
        },
      } as typeof ear);
      controller.dispose();
      controller = listens;
      owners.set(700, ME);
      step();
      world(WorldEventPhase.Strike, WorldEventKind.Volcano);
      world(WorldEventPhase.Strike, WorldEventKind.SeaStorm);
      expect(drain()).toEqual(["world/volcano", "world/sea-storm"]);
      expect(asked[0].carries).toBeGreaterThan(400);
      expect(asked[1].carries).toBe(0);
    });

    it("only has sounds for what the engine still says", () => {
      const texts = en.events_display as Record<string, string>;
      const missing = [...Object.keys(NEWS), ...Object.keys(UNSEEN)].filter(
        (k) => !texts[k],
      );
      expect(missing).toEqual([]);
    });

    it("says a harvest, a thaw and an order turned down", () => {
      event("harvest");
      event("ice_front_ends");
      event("influence_refused_gold");
      event("harvest", 2);
      expect(drain()).toEqual(["world/harvest", "ice/thaw", "ui/refuse"]);
    });

    it("says when troops turn back by themselves, or can't leave", () => {
      event("boat_land_peace");
      event("landing_beach_lost");
      event("attack_closed_flood");
      event("army_massing");
      event("peace_spares");
      expect(drain()).toEqual([
        "alert/notice",
        "alert/bad-news",
        "alert/bad-news",
        "alert/notice",
        "ui/refuse",
      ]);
    });

    it("says a ship of mine is lost where I don't look, not where I do", () => {
      const lost = (ship: Fake) => {
        ship.active = false;
        step([ship], {
          [GameUpdateType.DisplayEvent]: [
            {
              playerID: 1,
              message: "events_display.unit_destroyed",
              unitID: ship.id,
            },
          ],
        });
      };
      const ships = [700, 900].map((tile) => old(UnitType.Warship, { tile }));
      far.add(900);
      drain();
      lost(ships[0]);
      expect(drain()).toEqual(["war/warship-lost"]);
      lost(ships[1]);
      expect(drain()).toEqual(["alert/bad-news"]);
    });

    it("hears a coast hit one of my boats, where the boat is", () => {
      const boat = old(UnitType.TransportShip, { target: 900 });
      const shelled = () =>
        step([], {
          [GameUpdateType.DisplayEvent]: [
            {
              playerID: 1,
              message: "events_display.boat_shelled",
              messageType: MessageType.ATTACK_FAILED,
              unitID: boat.id,
            },
          ],
        });
      shelled();
      shelled();
      expect(drain()).toEqual(["war/ship-hit"]);
    });

    it("leaves a country in the dark to the cyberattack", () => {
      const DARK = {
        ...ME,
        influence: () => ({ on: [{ kind: "cyberattack" }] }),
      };
      const port = old(UnitType.Port, { owner: DARK });
      port.offUntil = tick + 5;
      step([port]);
      for (let i = 0; i < 10; i++) step();
      expect(drain()).toEqual([]);
    });

    it("hears what others send me, not what I send", () => {
      const emoji = (senderID: number, recipientID: unknown) =>
        step([], {
          [GameUpdateType.Emoji]: [{ emoji: { senderID, recipientID } }],
        });
      emoji(2, 1);
      emoji(2, AllPlayers);
      emoji(2, 3);
      emoji(1, 2);
      expect(drain()).toEqual(["state/emoji", "state/emoji"]);
    });

    it("celebrates a rank the first time only", () => {
      const at = (rank: number) => {
        land = { me: 50, others: Array(rank - 1).fill(90) };
        for (let i = 0; i < 20; i++) step();
        return drain();
      };
      seconds = 60;
      expect(at(4)).toEqual([]);
      seconds = 100;
      expect(at(12)).toEqual([]);
      expect(at(9)).toEqual(["state/great-power"]);
      expect(at(12)).toEqual([]);
      expect(at(9)).toEqual([]);
      expect(at(1)).toEqual(["state/great-power"]);
    });

    it("ends a victory with fireworks, once its scene is over", () => {
      step([], { [GameUpdateType.Win]: [{}] });
      while (tick < VICTORY.opens * 10) step();
      expect(drain()).toEqual([]);
      for (let i = 0; i < 300; i++) step();
      const rockets = drain();
      expect(new Set(rockets)).toEqual(new Set(["world/fireworks"]));
      expect(rockets.length).toBeGreaterThan(7);
      expect(rockets.length).toBeLessThan(12);
    });

    it("has the music of the end ready before it is needed", () => {
      const at = (me: number, other: number) => {
        desk.preloaded.length = 0;
        land = { me, others: [other] };
        for (let i = 0; i < 20; i++) step();
        return desk.preloaded;
      };
      seconds = 600;
      expect(at(100, 80)).toEqual([]);
      expect(at(220, 80)).toEqual(["state/victory", "state/victory-scene"]);
      expect(at(180, 220)).toEqual(["state/defeat", "state/defeat-scene"]);
      expect(at(100, 120)).toEqual([]);
      expect(at(40, 120)).toEqual(["state/defeat", "state/defeat-scene"]);
    });
  });
});
