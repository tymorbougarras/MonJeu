import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  EmpBlock,
  PlayerInfo,
  PlayerType,
  Relation,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  EMP_AIM_RADIUS,
  EMP_CITY_FACTOR,
  EMP_CITY_MAX_SHARE,
  EMP_CITY_RETURN_SHARE,
  EMP_LAUNCHERS,
  EMP_OFF_TICKS,
  EMP_POST_TICKS,
  EMP_PRICE,
  EMP_PRICE_STEP,
  EMP_PRICE_TICKS,
  EMP_RANGE,
  EMP_RELOAD_TICKS,
  EMP_SAM_TICKS,
  EMP_SHELTER_TICKS,
} from "@sovnation/engine-lib/game/EmpRules";
import {
  packUnitUpdates,
  unpackUnitUpdates,
} from "@sovnation/engine-lib/game/PackedUnitUpdates";
import {
  Harm,
  STRIKE_KNOCKOUT_TICKS,
  STRIKE_SHELTER_TICKS,
} from "@sovnation/engine-lib/game/StrikeRules";
import { ConstructionExecution } from "@sovnation/engine/execution/ConstructionExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import {
  empBlock,
  planEmpShot,
} from "@sovnation/engine/execution/strike/EmpShot";
import {
  bombImpact,
  missileImpact,
  noToll,
} from "@sovnation/engine/execution/strike/Strike";
import { SubmarineExecution } from "@sovnation/engine/execution/SubmarineExecution";
import { Game, Player, Unit } from "@sovnation/engine/game/Game";
import { answerPeace, offerPeace } from "@sovnation/engine/game/Peace";
import { setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";
import { TestConfig } from "./util/TestConfig";
import { executeTicks } from "./util/utils";

/**
 * SovNation: EMP missiles. On an open plain of 200 by 200, `me` holds the
 * west and `them` the east, up to x = 100; `me` fires from (90, 100).
 */
const MAP = "big_plains";
let game: Game;
let me: Player;
let them: Player;
let base: Unit;
let said: Array<{ key: string; to: string | null }>;

const at = (x: number, y: number): TileRef => game.ref(x, y);

function build(
  p: Player,
  type: UnitType,
  x: number,
  y: number,
  level = 1,
): Unit {
  const unit = p.buildUnit(type as UnitType.City, at(x, y), {}, true);
  for (let i = 1; i < level; i++) unit.increaseLevel();
  return unit;
}

/** As a click does: a build order, two ticks to be carried out. */
function fire(by: Player, tile: TileRef, amount?: number): void {
  game.addExecution(
    new ConstructionExecution(by, UnitType.EmpMissile, tile, undefined, amount),
  );
  executeTicks(game, 3);
}

const inFlight = (p: Player = me) => p.units(UnitType.EmpMissile);

/** Until no missile flies any more. */
function land(): void {
  for (let i = 0; i < 100; i++) {
    if (inFlight(me).length + inFlight(them).length === 0) return;
    executeTicks(game, 1);
  }
  throw new Error("a missile never lands");
}

function block(tile: TileRef, by: Player = me): EmpBlock | null {
  const shot = planEmpShot(game, by, tile);
  return "launcher" in shot ? null : shot.block;
}

beforeEach(async () => {
  game = await setup(MAP, { instantBuild: true }, [
    new PlayerInfo("me", PlayerType.Human, null, "me_id"),
    new PlayerInfo("them", PlayerType.Human, null, "them_id"),
    new PlayerInfo("third", PlayerType.Human, null, "third_id"),
  ]);
  me = game.player("me_id");
  them = game.player("them_id");
  for (let x = 0; x < 200; x++) {
    for (let y = 40; y < 160; y++) {
      if (game.isLand(at(x, y))) (x < 100 ? me : them).conquer(at(x, y));
    }
  }
  me.addGold(10_000_000n);
  them.addGold(10_000_000n);
  me.addTroops(300_000);
  them.addTroops(300_000);
  base = build(me, UnitType.Factory, 90, 100);
  said = [];
  const say = game.displayMessage.bind(game);
  vi.spyOn(game, "displayMessage").mockImplementation((...args) => {
    said.push({ key: args[0], to: args[2] });
    say(...args);
  });
  executeTicks(game, 2);
});

describe("what it does", () => {
  test("the building it hits is off for 30 seconds, whole", () => {
    const city = build(them, UnitType.City, 130, 100, 3);
    const tiles = them.numTilesOwned();
    fire(me, city.tile());
    expect(inFlight()).toHaveLength(1);
    expect(city.isDisabled()).toBe(false);
    land();
    expect(city.isDisabled()).toBe(true);
    expect(city.isUnderConstruction()).toBe(true);
    executeTicks(game, EMP_OFF_TICKS - 2);
    expect(city.isDisabled()).toBe(true);
    executeTicks(game, 3);
    expect(city.isDisabled()).toBe(false);
    expect(city.isUnderConstruction()).toBe(false);
    expect(city.level()).toBe(3);
    expect(them.numTilesOwned()).toBe(tiles);
    expect(game.hasFallout(city.tile())).toBe(false);
  });

  test.each(Structures.types)(
    "%s can be switched off, and launches unless it is a bridge",
    (type) => {
      const target = build(them, type, 130, 100);
      // Two: a defence post and a launcher stop the first one.
      build(me, UnitType.City, 95, 90);
      fire(me, target.tile(), 2);
      land();
      expect(target.isDisabled()).toBe(true);
      // Off, it launches nothing itself.
      expect(block(base.tile(), them)).toBe("too_far");
      executeTicks(game, EMP_OFF_TICKS + 1);
      expect(block(base.tile(), them)).toBe(
        type === UnitType.MilitaryBridge ? "too_far" : null,
      );
    },
  );

  test("it hits one building, and nothing around it", () => {
    const post = build(them, UnitType.Farm, 130, 100);
    const next = build(them, UnitType.Farm, 131, 100);
    for (let i = 0; i < 10; i++) build(them, UnitType.Farm, 150, 60 + i);
    const troops = them.troops();
    fire(me, post.tile());
    land();
    expect(post.isDisabled()).toBe(true);
    expect(next.isDisabled()).toBe(false);
    expect(them.troops()).toBe(troops);
  });

  test("a click beside a building aims at it, far from any it does nothing", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    expect(planEmpShot(game, me, at(130, 108)).target?.id()).toBe(farm.id());
    expect(block(at(130, 108))).toBe(null);
    expect(block(at(130, 100 + EMP_AIM_RADIUS + 1))).toBe("no_target");
    expect(block(at(60, 60))).toBe("no_target");
    const gold = me.gold();
    fire(me, at(130, 100 + EMP_AIM_RADIUS + 1));
    expect(inFlight()).toHaveLength(0);
    expect(me.gold()).toBe(gold);
  });

  test("its flight is short and flat, and lands on the building", () => {
    const far = build(them, UnitType.Farm, 189, 100);
    fire(me, far.tile());
    const [missile] = inFlight();
    const path = missile.trajectory();
    expect(path[0]).toBe(base.tile());
    expect(path[path.length - 1]).toBe(far.tile());
    expect(path.length).toBeLessThan(60);
    expect(Math.min(...path.map((t) => game.y(t)))).toBeGreaterThan(80);
    land();
    expect(missile.reachedTarget()).toBe(true);
    expect(far.isDisabled()).toBe(true);
  });
});

describe("the soldiers of a city", () => {
  test("leave the army with it, and most of them come back", () => {
    const city = build(them, UnitType.City, 130, 100);
    const all = them.troops();
    const cap = game.config().maxTroops(them);
    const share = Math.min(
      EMP_CITY_MAX_SHARE,
      (EMP_CITY_FACTOR * game.config().cityTroopIncrease()) / cap,
    );
    fire(me, city.tile());
    land();
    const gone = all - them.troops();
    expect(gone).toBeGreaterThan(0);
    expect(gone).toBeCloseTo(all * share, -1);
    executeTicks(game, EMP_OFF_TICKS + 2);
    expect(them.troops()).toBeCloseTo(
      all - gone * (1 - EMP_CITY_RETURN_SHARE),
      -1,
    );
  });

  test("never more than a quarter of the army", () => {
    const city = build(them, UnitType.City, 130, 100, 40);
    const all = them.troops();
    fire(me, city.tile());
    land();
    expect(them.troops()).toBeCloseTo(all * (1 - EMP_CITY_MAX_SHARE), -1);
  });

  test("come back even if the city is lost meanwhile", () => {
    const city = build(them, UnitType.City, 130, 100);
    fire(me, city.tile());
    land();
    const left = them.troops();
    city.delete(false);
    executeTicks(game, 2);
    expect(them.troops()).toBeGreaterThan(left);
    const now = them.troops();
    executeTicks(game, EMP_OFF_TICKS);
    expect(them.troops()).toBe(now);
  });

  test("other buildings hold none", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    const all = them.troops();
    fire(me, farm.tile());
    land();
    executeTicks(game, EMP_OFF_TICKS + 2);
    expect(them.troops()).toBe(all);
  });
});

describe("launching", () => {
  test("the nearest ready building fires, then reloads for a minute", () => {
    const near = build(me, UnitType.City, 98, 100);
    build(them, UnitType.SAMLauncher, 180, 100);
    for (let i = 0; i < 10; i++) build(them, UnitType.Farm, 130, 60 + 3 * i);
    fire(me, at(130, 60));
    expect(inFlight()[0].trajectory()[0]).toBe(near.tile());
    expect(near.empFiredAt()).toBeGreaterThan(0);
    fire(me, at(130, 63));
    expect(inFlight()[1].trajectory()[0]).toBe(base.tile());
    expect(block(at(130, 60))).toBe("reloading");
    executeTicks(game, EMP_RELOAD_TICKS + 1);
    expect(block(at(130, 66))).toBe(null);
  });

  test(`up to ${EMP_RANGE} tiles`, () => {
    const inReach = build(them, UnitType.Farm, 90 + EMP_RANGE, 100);
    expect(block(inReach.tile())).toBe(null);
    base.delete(false);
    build(me, UnitType.Factory, 89, 100);
    expect(block(inReach.tile())).toBe("too_far");
  });

  test("ships of war launch it too, and a submarine shows itself", () => {
    expect(EMP_LAUNCHERS).toContain(UnitType.AircraftCarrier);
    expect(EMP_LAUNCHERS).toContain(UnitType.Submarine);
    base.delete(false);
    const farm = build(them, UnitType.Farm, 130, 100);
    expect(block(farm.tile())).toBe("too_far");
    const sub = me.buildUnit(UnitType.Submarine, at(95, 100), {
      patrolTile: at(95, 100),
    });
    game.addExecution(new SubmarineExecution(sub));
    executeTicks(game, 2);
    sub.setTargetable(false);
    fire(me, farm.tile());
    expect(inFlight()).toHaveLength(1);
    executeTicks(game, 1);
    expect(sub.isTargetable()).toBe(true);
  });

  test("a carrier under repair launches nothing", () => {
    base.delete(false);
    const farm = build(them, UnitType.Farm, 130, 100);
    const carrier = me.buildUnit(UnitType.AircraftCarrier, at(95, 100), {
      patrolTile: at(95, 100),
    });
    expect(block(farm.tile())).toBe(null);
    carrier.updateWarshipState({ state: "docked" });
    expect(block(farm.tile())).toBe("too_far");
  });

  test("each one fired within the minute makes the next dearer", () => {
    for (let i = 0; i < 20; i++) build(them, UnitType.Farm, 130, 60 + 3 * i);
    build(me, UnitType.City, 95, 90);
    build(me, UnitType.City, 95, 95);
    const cost = () =>
      Number(game.unitInfo(UnitType.EmpMissile).cost(game, me));
    expect(cost()).toBe(EMP_PRICE);
    const gold = Number(me.gold());
    fire(me, at(130, 60));
    expect(Number(me.gold())).toBe(gold - EMP_PRICE);
    expect(cost()).toBe(EMP_PRICE + EMP_PRICE_STEP);
    fire(me, at(130, 63));
    expect(cost()).toBe(EMP_PRICE + 2 * EMP_PRICE_STEP);
    expect(Number(me.gold())).toBe(gold - 2 * EMP_PRICE - EMP_PRICE_STEP);
    // Their own price is untouched.
    expect(game.unitInfo(UnitType.EmpMissile).cost(game, them)).toBe(
      BigInt(EMP_PRICE),
    );
    executeTicks(game, EMP_PRICE_TICKS + 1);
    expect(cost()).toBe(EMP_PRICE);
  });

  test("no gold, no missile", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    me.removeGold(me.gold() - BigInt(EMP_PRICE - 1));
    fire(me, farm.tile());
    expect(inFlight()).toHaveLength(0);
    me.addGold(1n);
    fire(me, farm.tile());
    expect(inFlight()).toHaveLength(1);
  });

  test("several at once, from as many buildings", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    build(me, UnitType.City, 95, 90);
    fire(me, farm.tile(), 5);
    expect(inFlight()).toHaveLength(2);
    land();
    expect(farm.isDisabled()).toBe(true);
  });

  test("turned off with the rest in the game's options", async () => {
    const off = await setup(
      MAP,
      { instantBuild: true, disabledUnits: [UnitType.EmpMissile] },
      [new PlayerInfo("me", PlayerType.Human, null, "me_id")],
    );
    const p = off.player("me_id");
    p.conquer(off.ref(50, 100));
    p.addGold(10_000_000n);
    expect(p.canBuild(UnitType.EmpMissile, off.ref(50, 100))).toBe(false);
  });

  test("the screen is told the target, or why none leaves", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    const ask = (tile: TileRef) =>
      me.buildableUnits(tile, [UnitType.EmpMissile])[0];
    expect(ask(at(132, 100))).toMatchObject({
      canBuild: base.tile(),
      emp: { target: farm.tile(), block: null },
    });
    fire(me, farm.tile());
    const until = base.empFiredAt() + EMP_RELOAD_TICKS;
    expect(ask(farm.tile())).toMatchObject({
      canBuild: false,
      emp: { target: farm.tile(), block: "reloading", until },
    });
    expect(ask(at(60, 60)).emp).toEqual({
      target: null,
      block: "no_target",
      until: 0,
    });
    expect(ask(at(132, 100)).cost).toBe(BigInt(EMP_PRICE + EMP_PRICE_STEP));
  });
});

describe("limits", () => {
  test("two minutes of shelter from another one, but not from bombs", () => {
    const farm = build(them, UnitType.Farm, 130, 100, 2);
    build(me, UnitType.City, 95, 90);
    fire(me, farm.tile());
    land();
    expect(block(farm.tile())).toBe("off");
    executeTicks(game, EMP_OFF_TICKS + 1);
    expect(block(farm.tile())).toBe("sheltered");
    const toll = noToll();
    missileImpact(game, me, farm.tile(), farm, toll);
    expect([...toll.hits]).toEqual([[farm.id(), Harm.Stopped]]);
    executeTicks(game, STRIKE_KNOCKOUT_TICKS + 1);
    // Now the shelter that follows a strike covers it.
    expect(block(farm.tile())).toBe("sheltered");
    executeTicks(game, STRIKE_SHELTER_TICKS + 1);
    expect(block(farm.tile())).toBe(null);
  });

  test("the shelter ends", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    fire(me, farm.tile());
    land();
    executeTicks(game, EMP_OFF_TICKS + EMP_SHELTER_TICKS + 1);
    expect(block(farm.tile())).toBe(null);
  });

  test("a quarter of a country's buildings at once, one at least", () => {
    const farms: Unit[] = [];
    for (let i = 0; i < 8; i++) {
      farms.push(build(them, UnitType.Farm, 130, 60 + 5 * i));
      build(me, UnitType.City, 95, 60 + 5 * i);
    }
    fire(me, farms[0].tile());
    fire(me, farms[1].tile());
    // Both still in the air: they count.
    expect(inFlight()).toHaveLength(2);
    expect(block(farms[2].tile())).toBe("too_many");
    // A second one at the same building may leave: it can saturate a defence.
    expect(block(farms[1].tile())).toBe(null);
    land();
    expect(block(farms[2].tile())).toBe("too_many");
    executeTicks(game, EMP_OFF_TICKS + 1);
    expect(block(farms[2].tile())).toBe(null);
    for (const f of farms.slice(1)) f.delete(false);
    executeTicks(game, EMP_SHELTER_TICKS);
    expect(block(farms[0].tile())).toBe(null);
  });

  test("a building being built or converted is left alone", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    farm.setUnderConstruction(true);
    expect(block(farm.tile())).toBe("off");
    farm.setUnderConstruction(false);
    farm.knockOut(300);
    expect(planEmpShot(game, me, farm.tile())).toMatchObject({
      block: "off",
      until: game.ticks() + 300,
    });
  });

  test("a strike on a building that is only switched off is a first hit", () => {
    const farm = build(them, UnitType.Farm, 130, 100, 2);
    const next = build(them, UnitType.Farm, 132, 100, 2);
    farm.disable(EMP_OFF_TICKS);
    next.disable(EMP_OFF_TICKS);
    const toll = noToll();
    missileImpact(game, me, farm.tile(), farm, toll);
    expect([...toll.hits]).toEqual([[farm.id(), Harm.Stopped]]);
    expect(farm.level()).toBe(2);
    expect(farm.isDisabled()).toBe(false);
    executeTicks(game, EMP_OFF_TICKS + 1);
    expect(farm.isUnderConstruction()).toBe(true);
    // Hit again while a strike has stopped it, it loses its level.
    missileImpact(game, me, farm.tile(), farm, toll);
    expect(farm.level()).toBe(1);
    expect([...toll.hits]).toEqual([[farm.id(), Harm.Broken]]);
    // A bomb beside it stops what was only switched off.
    next.disable(EMP_OFF_TICKS);
    bombImpact(game, me, at(133, 100), null, noToll());
    expect(next.conversionEnd()).toBeGreaterThan(game.ticks());
  });

  test("captured while off, a building converts as any other", () => {
    game.addExecution(new PlayerExecution(me), new PlayerExecution(them));
    executeTicks(game, 2);
    const city = build(them, UnitType.City, 101, 100);
    city.disable(EMP_OFF_TICKS);
    me.conquer(city.tile());
    executeTicks(game, 1);
    expect(city.owner().name()).toBe("me");
    expect(city.isDisabled()).toBe(false);
    expect(city.isConverting()).toBe(true);
    // Switched off, then retaken: back in service at once.
    them.conquer(city.tile());
    executeTicks(game, 1);
    expect(city.owner().name()).toBe("them");
    expect(city.isUnderConstruction()).toBe(false);
  });
});

describe("defence", () => {
  test("a defence post stops one, not the second", () => {
    const post = build(them, UnitType.DefensePost, 140, 100);
    const farm = build(them, UnitType.Farm, 145, 100);
    build(me, UnitType.City, 95, 90);
    fire(me, farm.tile());
    land();
    expect(farm.isDisabled()).toBe(false);
    expect(post.empGuardReadyAt()).toBeGreaterThan(game.ticks());
    expect(said).toContainEqual({
      key: "events_display.emp_missile_shot_down",
      to: "me_id",
    });
    fire(me, farm.tile());
    land();
    expect(farm.isDisabled()).toBe(true);
    executeTicks(game, EMP_POST_TICKS);
    expect(post.empGuardReadyAt()).toBeLessThanOrEqual(game.ticks());
  });

  test("a missile launcher stops it with a shot it does not take from bombs", () => {
    const sam = build(them, UnitType.SAMLauncher, 140, 100);
    const farm = build(them, UnitType.Farm, 145, 100);
    sam.launch(); // Reloading after a bomb.
    expect(sam.isInCooldown()).toBe(true);
    const queue = [...sam.missileTimerQueue()];
    fire(me, farm.tile());
    land();
    expect(farm.isDisabled()).toBe(false);
    expect(sam.missileTimerQueue()).toEqual(queue);
    executeTicks(game, EMP_SAM_TICKS);
    expect(sam.empGuardReadyAt()).toBeLessThanOrEqual(game.ticks());
  });

  test("a launcher that is off stops nothing", () => {
    const sam = build(them, UnitType.SAMLauncher, 140, 100);
    const farm = build(them, UnitType.Farm, 145, 100);
    for (let i = 0; i < 6; i++) build(them, UnitType.Farm, 190, 60 + i);
    sam.disable(EMP_OFF_TICKS);
    fire(me, farm.tile());
    land();
    expect(farm.isDisabled()).toBe(true);
  });

  test("whoever else holds the sky below lets it through", () => {
    const third = game.player("third_id");
    third.conquer(at(120, 100));
    build(third, UnitType.DefensePost, 120, 100);
    const farm = build(them, UnitType.Farm, 145, 100);
    fire(me, farm.tile());
    land();
    expect(farm.isDisabled()).toBe(true);
  });
});

describe("war and peace", () => {
  test("it leaves: it is war, and they resent it, even shot down", () => {
    build(them, UnitType.DefensePost, 140, 100);
    const farm = build(them, UnitType.Farm, 145, 100);
    expect(game.wars().atWar(me, them)).toBe(false);
    fire(me, farm.tile());
    expect(game.wars().between(me, them)).toMatchObject({
      startedBy: me.smallID(),
    });
    expect(them.relation(me)).toBeLessThanOrEqual(Relation.Neutral);
    land();
    expect(farm.isDisabled()).toBe(false);
    expect(game.wars().atWar(me, them)).toBe(true);
    // A lone shot is a short war.
    executeTicks(game, 700);
    expect(game.wars().atWar(me, them)).toBe(false);
  });

  test("a peace takes those in flight out of the sky, and none leaves", () => {
    const farm = build(them, UnitType.Farm, 180, 100);
    build(me, UnitType.City, 95, 90);
    fire(me, farm.tile());
    expect(offerPeace(game, me, them)).toBe(true);
    expect(answerPeace(game, me, them, true)).toBe(true);
    expect(inFlight()).toHaveLength(0);
    executeTicks(game, 60);
    expect(farm.isDisabled()).toBe(false);
    expect(block(farm.tile())).toBe("peace");
    // It was a small thing: nothing to say about nukes.
    expect(said.map((m) => m.key)).not.toContain(
      "events_display.peace_nukes_cancelled",
    );
  });

  test("not at an ally, nor during the opening truce", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    const request = me.createAllianceRequest(them);
    request!.accept();
    expect(block(farm.tile())).toBe("ally");
    me.breakAlliance(me.allianceWith(them)!);
    expect(block(farm.tile())).toBe(null);
    (game.config() as TestConfig).setSpawnImmunityDuration(10_000);
    expect(block(farm.tile())).toBe("truce");
  });

  test("both sides are told what it did", () => {
    const city = build(them, UnitType.City, 130, 100);
    const farm = build(them, UnitType.Farm, 130, 60);
    for (let i = 0; i < 8; i++) build(them, UnitType.Farm, 190, 60 + i);
    build(me, UnitType.City, 95, 90);
    fire(me, city.tile());
    land();
    fire(me, farm.tile());
    land();
    expect(said).toEqual([
      { key: "events_display.emp_missile_landed", to: "me_id" },
      { key: "events_display.emp_missile_hit_city", to: "them_id" },
      { key: "events_display.emp_missile_landed", to: "me_id" },
      { key: "events_display.emp_missile_hit", to: "them_id" },
    ]);
  });
});

describe("what leaves the engine", () => {
  test("a building switched off is told from a captured one", () => {
    const farm = build(them, UnitType.Farm, 130, 100);
    const roundTrip = () => {
      const { packedUnitUpdates, packedMissileTimers } = packUnitUpdates([
        farm.toUpdate(),
      ]);
      return unpackUnitUpdates(packedUnitUpdates, packedMissileTimers)[0];
    };
    expect(roundTrip().conversion).toBeUndefined();
    farm.disable(EMP_OFF_TICKS);
    const start = game.ticks();
    expect(roundTrip()).toMatchObject({
      unitType: UnitType.Farm,
      ownerID: them.smallID(),
      conversion: { start, end: start + EMP_OFF_TICKS, emp: true },
    });
    farm.knockOut(STRIKE_KNOCKOUT_TICKS);
    expect(roundTrip().conversion).toEqual({
      start,
      end: start + STRIKE_KNOCKOUT_TICKS,
    });
  });

  test("a game saved in the air, and with soldiers cut off, goes on the same", async () => {
    const city = build(them, UnitType.City, 150, 100);
    build(them, UnitType.SAMLauncher, 199, 159);
    build(me, UnitType.City, 95, 90);
    game.addExecution(
      new ConstructionExecution(me, UnitType.EmpMissile, city.tile()),
    );
    await expectSnapshotRoundTrip(game, MAP, 5);
    expect(inFlight()).toHaveLength(1);
    await expectSnapshotRoundTrip(game, MAP, 5);
    land();
    expect(empBlock(game, me, city)?.block).toBe("off");
    await expectSnapshotRoundTrip(game, MAP, EMP_OFF_TICKS + 10);
  });
});
