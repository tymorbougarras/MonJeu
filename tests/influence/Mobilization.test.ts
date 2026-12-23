import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  CYBER_WAVE_TICKS,
  INFLUENCE_TICKS,
  LEVY_HOME_TICKS,
  LEVY_POUR_TICKS,
  LEVY_SHARE,
  townLevels,
} from "@sovnation/engine-lib/game/InfluenceRules";
import type { TrainExecution } from "@sovnation/engine/execution/TrainExecution";
import type { Attack, Player } from "@sovnation/engine/game/Game";
import { TrainStation } from "@sovnation/engine/game/TrainStation";
import { expectSameAfterSave, linesOf, world, World } from "./InfluenceSetup";

/** SovNation: "Mobilisation générale", a whole people under arms. */

const { Human } = PlayerType;
const LONG = INFLUENCE_TICKS.mobilization;

let w: World;
let me: Player;
let them: Player;
let twin: Player;

const at = (x: number, y: number) => w.game.ref(x, y);

beforeEach(async () => {
  w = await world(
    [
      ["me", Human, 80],
      ["them", Human, 40],
      ["twin", Human, 80],
    ],
    { alive: true, troops: 400_000 },
  );
  [me, them, twin] = w.players;
  for (const [p, x] of [
    [me, 20],
    [twin, 140],
  ] as const) {
    p.buildUnit(UnitType.City, at(x, 60), {});
    p.buildUnit(UnitType.City, at(x + 20, 140), {});
  }
});

test("soldiers leave the towns, fight a minute, and go home", () => {
  const aim = w.aim(me, "mobilization");
  const config = w.game.config();
  expect(aim.size).toBeCloseTo(
    (config.maxTroops(me) - config.maxTroopsWithoutCities(me)) * LEVY_SHARE,
    -1,
  );
  w.order(me, "mobilization");
  w.run(LEVY_POUR_TICKS + 10);
  // The twin did the same but for the levy: that is the only difference.
  const more = me.troops() - twin.troops();
  expect(more / aim.size).toBeGreaterThan(0.95);
  expect(more / aim.size).toBeLessThan(1.1);
  expect(me.levied()).toBeCloseTo(aim.size, -2);
  w.run(LONG);
  expect(me.levied()).toBe(null);
  const left = (me.troops() - twin.troops()) / aim.size;
  expect(Math.abs(left)).toBeLessThan(0.12);
  expect(linesOf(w, me)).toContain("mobilization_over");
});

test("nobody works meanwhile: no gold comes in", () => {
  w.order(me, "mobilization");
  const before = me.gold();
  w.run(100);
  expect(me.gold()).toBe(before);
  w.run(LONG);
  expect(me.gold()).toBeGreaterThan(before);
});

test("the levy shares the losses: those who fell don't come home", () => {
  w.order(me, "mobilization");
  w.run(LEVY_POUR_TICKS + 10);
  const levied = me.levied()!;
  w.run(LONG - LEVY_POUR_TICKS - LEVY_HOME_TICKS - 20);
  expect(me.levied()).toBe(levied);
  me.removeTroops(me.troops() / 2);
  w.run(LEVY_HOME_TICKS / 2);
  // Half of them fell with half of the army, some are home already.
  expect(me.levied()).toBeLessThan(levied * 0.7);
  expect(me.levied()).toBeGreaterThan(levied * 0.2);
});

test("no town, nobody to call up; and not twice in a row", () => {
  expect(w.aim(them, "mobilization").block).toBe("no_city");
  w.order(me, "mobilization");
  expect(w.aim(me, "mobilization").block).toBe("running");
  w.run(LONG + 1);
  expect(w.aim(me, "mobilization").block).toBe("sheltered");
});

test("a save in the middle of it goes on the same", async () => {
  w.order(me, "mobilization");
  w.run(60);
  await expectSameAfterSave(w, LONG);
});

describe("soldiers away from home when the levy ends", () => {
  /** All but a few of `p`'s soldiers, on their way to `them`. */
  function march(p: Player): Attack {
    const many = p.troops() - 1_000;
    p.removeTroops(many);
    return p.createAttack(them, many, null, new Set());
  }

  test("those attacking lay down their arms too", () => {
    const { size } = w.aim(me, "mobilization");
    w.order(me, "mobilization");
    w.run(LONG - LEVY_HOME_TICKS - 5);
    const mine = march(me);
    const theirs = march(twin);
    w.run(LEVY_HOME_TICKS + 10);
    expect(me.levied()).toBe(null);
    const more =
      me.troops() + mine.troops() - (twin.troops() + theirs.troops());
    expect(Math.abs(more / size)).toBeLessThan(0.15);
    // And home isn't emptied to pay for them.
    expect(me.troops()).toBeGreaterThan(900);
  });

  test("those in the air as well", () => {
    const { size } = w.aim(me, "mobilization");
    w.order(me, "mobilization");
    w.run(LONG - LEVY_HOME_TICKS - 5);
    const fly = (p: Player) => {
      const over = at(p === me ? 30 : 150, 100);
      return p.buildUnit(UnitType.TransportPlane, over, {
        troops: Math.floor(p.troops() * 0.9),
        targetTile: over,
      });
    };
    const mine = fly(me);
    const theirs = fly(twin);
    w.run(LEVY_HOME_TICKS + 10);
    expect(me.levied()).toBe(null);
    const more =
      me.troops() + mine.troops() - (twin.troops() + theirs.troops());
    expect(Math.abs(more / size)).toBeLessThan(0.15);
  });

  test("those given to a friend haven't fallen", () => {
    const { size } = w.aim(me, "mobilization");
    w.order(me, "mobilization");
    w.run(LONG - LEVY_HOME_TICKS - 5);
    const gift = Math.floor(twin.troops() / 2);
    expect(me.donateTroops(them, gift)).toBe(true);
    twin.removeTroops(gift);
    w.run(LEVY_HOME_TICKS + 10);
    expect(me.levied()).toBe(null);
    expect(Math.abs((me.troops() - twin.troops()) / size)).toBeLessThan(0.15);
  });
});

test("its trains bring nothing home either, even from abroad", () => {
  const abroad = them.buildUnit(UnitType.City, at(100, 100), {}, true);
  const station = new TrainStation(w.game, abroad);
  const train = {
    owner: () => me,
    tradeStopsVisited: () => 1,
  } as unknown as TrainExecution;
  const earns = () => {
    const before = me.gold();
    station.onTrainStop(train);
    return Number(me.gold() - before);
  };
  expect(earns()).toBeGreaterThan(0);
  w.order(me, "mobilization");
  expect(earns()).toBe(0);
});

test("a cyberattack stops no levy: its towns are dark, not empty", () => {
  // The same order, asked in the dark.
  const lit = w.aim(me, "mobilization");
  w.order(them, "cyberattack", { on: me });
  w.run(CYBER_WAVE_TICKS + 5);
  expect(me.units(UnitType.City).every((c) => c.isUnderConstruction())).toBe(
    true,
  );
  const dark = w.aim(me, "mobilization");
  expect(dark.block).toBe(null);
  expect(dark.price).toBe(lit.price);
  expect(dark.size / lit.size).toBeCloseTo(1, 1);
  w.order(me, "mobilization");
  w.run(LEVY_POUR_TICKS + 10);
  expect(me.levied()! / dark.size).toBeGreaterThan(0.95);
});

test("the dark falling on a levy that is leaving doesn't cut it short", () => {
  const { size } = w.aim(me, "mobilization");
  w.order(me, "mobilization");
  w.run(10);
  w.order(them, "cyberattack", { on: me });
  w.run(LEVY_POUR_TICKS + 10);
  expect(me.levied()! / size).toBeGreaterThan(0.95);
});

test("a town just captured sends nobody", () => {
  const city = them.buildUnit(UnitType.City, at(100, 60), {});
  me.captureUnit(city);
  expect(city.isUnderConstruction()).toBe(true);
  const own = me.units(UnitType.City).length - 1;
  expect(townLevels(me)).toBe(own);
});
