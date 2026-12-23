import {
  Difficulty,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { MERCENARY_NOTICE_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { ArmyExecution } from "@sovnation/engine/execution/ArmyExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  bountyLure,
  hiredAgainstOther,
  INFLUENCE_TUNING,
  NationInfluence,
} from "@sovnation/engine/execution/nation/NationInfluence";
import type { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationStrikeBehavior } from "@sovnation/engine/execution/nation/NationStrikeBehavior";
import { bridges } from "@sovnation/engine/game/Bridges";
import type { Player } from "@sovnation/engine/game/Game";
import { world, World } from "./InfluenceSetup";

/**
 * SovNation: nations use the six influences, each for a reason, at every
 * difficulty, and never more of them at once on a person than their tuning
 * says. `us` is a nation west of `them`, `third` a nation east of them.
 */
const { Human, Nation } = PlayerType;
const ALL = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];

let w: World;
let us: Player;
let them: Player;
let third: Player;

const at = (x: number, y: number) => w.game.ref(x, y);
const calm = {
  fear: () => 0,
  grudge: () => 0,
  inGrace: () => false,
} as unknown as NationStance;
/** What `us` thinks of this tick: its dice are thrown anew each time. */
const mind = (player = us) => new NationInfluence(w.game, player, calm, null);
const running = (on: Player) => w.game.influences().on(on.smallID());

async function start(
  difficulty: Difficulty,
  victim: PlayerType = Nation,
  alive = false,
) {
  w = await world(
    [
      ["us", Nation, 80],
      ["them", victim, 80],
      ["third", Nation, 40],
    ],
    { difficulty, gold: 50_000_000, alive, troops: 600_000 },
  );
  [us, them, third] = w.players;
  for (const [type, x] of [
    [UnitType.City, 100],
    [UnitType.Port, 105],
    [UnitType.Port, 110],
    [UnitType.Port, 115],
    [UnitType.Airport, 120],
    [UnitType.Factory, 125],
    [UnitType.MissileSilo, 130],
    [UnitType.SAMLauncher, 135],
  ] as const) {
    them.buildUnit(type as UnitType.City, at(x, 50), {}, true);
  }
}

/** Rounds of thought, at war with `them`: what was ordered, by kind. */
function rounds(count: number, think: (n: NationInfluence) => void) {
  const kinds = new Set<InfluenceKind>();
  let most = 0;
  for (let i = 0; i < count; i++) {
    w.game.wars().hostile(us, them, w.game.ticks());
    think(mind());
    w.run(3);
    const now = running(them).filter((f) => f.kind !== "mobilization");
    for (const f of now) kinds.add(f.kind);
    most = Math.max(most, now.length);
  }
  return { kinds, most };
}

describe.each(ALL)("on %s", (difficulty) => {
  test("an enemy gets a price on its head, an embargo, mercenaries", async () => {
    await start(difficulty);
    const { kinds } = rounds(900, (n) => n.act(null));
    expect([...kinds].sort()).toEqual(["bounty", "embargo", "mercenaries"]);
  });

  test("a person is never under more than its share", async () => {
    await start(difficulty, Human);
    const { most } = rounds(900, (n) => n.act(null));
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(INFLUENCE_TUNING[difficulty].atPerson);
  });

  test("the lights go off before its bombs, and over its planes", async () => {
    await start(difficulty);
    let off = false;
    for (let i = 0; i < 100 && !off; i++) {
      off = mind().blackOut(them, 1_000_000n);
      w.run(1);
    }
    expect(off).toBe(true);
    w.run(1);
    expect(running(them).map((f) => f.kind)).toEqual(["cyberattack"]);

    await start(difficulty);
    rounds(150, (n) => n.cover(them));
    const prices = w.news.filter((n) => n.kind === "cyberattack");
    expect(prices.length).toBeGreaterThan(0);
  });

  test("invaded by many, it calls its people up", async () => {
    await start(difficulty);
    us.buildUnit(UnitType.City, at(40, 50), {}, true);
    w.game.addExecution(new AttackExecution(550_000, them, us.id()));
    w.run(1);
    for (let i = 0; i < 100 && us.levied() === null; i++) {
      mind().defend();
      w.run(1);
    }
    expect(us.levied()).not.toBeNull();
  });

  test("its people rise on the land it lost, and not under many eyes", async () => {
    await start(difficulty);
    for (let x = 60; x < 80; x++) {
      for (let y = 0; y < 60; y++) them.conquer(at(x, y));
    }
    for (let i = 0; i < 100 && running(them).length === 0; i++) {
      mind().defend();
      w.run(1);
    }
    expect(running(them).map((f) => f.kind)).toEqual(["guerrilla"]);
  });
});

test("nothing is done to a friend, a partner in a peace, or the new", async () => {
  await start(Difficulty.Impossible);
  vi.spyOn(us, "isPeacefulWith").mockReturnValue(true);
  const { most } = rounds(200, (n) => {
    n.act(null);
    n.cover(them);
    n.blackOut(them, 0n);
  });
  expect(most).toBe(0);
});

test("a nation without gold orders nothing", async () => {
  await start(Difficulty.Impossible);
  us.setGold(40_000n);
  const { most } = rounds(200, (n) => {
    us.setGold(40_000n);
    n.act(null);
    n.cover(them);
    n.defend();
  });
  expect(most).toBe(0);
});

test("a price on a neighbour's head draws whoever did not pay it", async () => {
  await start(Difficulty.Medium);
  expect(bountyLure(w.game, us, them, 2_000)).toBe(0);
  w.order(third, "bounty", { on: them, gold: 2_000_000 });
  w.run(80);
  const small = bountyLure(w.game, us, them, 100);
  const large = bountyLure(w.game, us, them, 2_000);
  expect(small).toBeGreaterThan(0);
  expect(large).toBeGreaterThan(small);
  expect(large).toBeLessThanOrEqual(2);
  expect(bountyLure(w.game, third, them, 2_000)).toBe(0);
});

test("mercenaries at work are left to whom they fight", async () => {
  await start(Difficulty.Medium, Nation, true);
  w.run(5);
  w.order(us, "mercenaries", { on: them, tile: at(82, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 10);
  const [company] = running(them);
  if (company.kind !== "mercenaries") throw new Error("no mercenaries");
  const army = w.game.playerBySmallID(company.army) as Player;
  expect(hiredAgainstOther(w.game, us, army)).toBe(true);
  expect(hiredAgainstOther(w.game, them, army)).toBe(false);
  expect(hiredAgainstOther(w.game, us, them)).toBe(false);
});

test("it marches on mercenaries who land on its ground", async () => {
  await start(Difficulty.Hard, Nation, true);
  w.run(5);
  w.order(us, "mercenaries", { on: them, tile: at(82, 100) });
  const sent = vi.spyOn(w.game, "addExecution");
  for (let i = 0; i < 40; i++) {
    mind(them).defend();
    w.run(1);
  }
  expect(sent.mock.calls.flat().some((e) => e instanceof ArmyExecution)).toBe(
    true,
  );
});

test("a bridge is a front: its mercenaries land at the end of it", async () => {
  await start(Difficulty.Impossible);
  // A river between the two.
  for (let y = 0; y < w.game.height(); y++) {
    for (let x = 74; x < 87; x++) {
      const owner = w.game.owner(at(x, y));
      if (owner.isPlayer()) (owner as Player).relinquish(at(x, y));
    }
  }
  const front = () => mind()["frontWith"](them);
  expect(front()).toBeNull();
  const [near, far] = [at(73, 100), at(87, 100)];
  const site = { lanes: [], cells: [], holder: 0, since: 0 };
  bridges(w.game).set(1, { near, far, ...site });
  expect(front()).toBe(far);
  // Whoever threw it.
  bridges(w.game).set(1, { near: far, far: near, ...site });
  expect(front()).toBe(far);
});

test("mercenaries are for who can pay a minute of them", async () => {
  await start(Difficulty.Impossible);
  const { price } = w.aim(us, "mercenaries", { on: them, tile: at(82, 100) });
  const hires = (gold: number) => {
    const { kinds } = rounds(300, (n) => {
      us.setGold(BigInt(gold));
      n.act(null);
    });
    return kinds.has("mercenaries");
  };
  expect(hires(Math.floor(price * 1.5))).toBe(false);
  expect(hires(price * 10)).toBe(true);
});

test("it sends its mercenaries away before its last coin", async () => {
  await start(Difficulty.Medium, Nation, true);
  w.run(5);
  w.order(us, "mercenaries", { on: them, tile: at(82, 100) });
  w.run(MERCENARY_NOTICE_TICKS + 10);
  mind().defend();
  w.run(1);
  expect(running(them)).toHaveLength(1);
  us.setGold(5_000n);
  mind().defend();
  w.run(1);
  expect(running(them)).toHaveLength(0);
  expect(Number(us.gold())).toBeGreaterThan(0);
});

test("without oil under an embargo, it plans no bombing, landing nor airlift", async () => {
  await start(Difficulty.Impossible);
  us.buildUnit(UnitType.Port, at(40, 50), {}, true);
  w.order(them, "embargo", { on: us });
  const strikes = new NationStrikeBehavior(
    new PseudoRandom(3),
    w.game,
    us,
    null,
    () => true,
  );
  const bombers = vi.spyOn(us, "units");
  const looked = () =>
    bombers.mock.calls.some(
      ([type]) => type === UnitType.Bomber || type === UnitType.Airport,
    );
  strikes["bomb"]({} as never);
  strikes["land"]({} as never);
  strikes["airlift"]({} as never);
  expect(looked()).toBe(false);
});
