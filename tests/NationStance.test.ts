import {
  Difficulty,
  MessageType,
  NationTemperament,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { PEACE_TICKS } from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AllianceRequestExecution } from "@sovnation/engine/execution/alliance/AllianceRequestExecution";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import {
  DIFFICULTY_DIALS,
  NationStance,
  nationStance,
  TEMPERAMENTS,
} from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { ConquestLedger } from "@sovnation/engine/game/ConquestLedger";
import { Game, Player } from "@sovnation/engine/game/Game";
import { createGame, L, W } from "./core/pathfinding/_fixtures";
import { playerInfo, setup } from "./util/Setup";
import { TestConfig } from "./util/TestConfig";

/**
 * SovNation's rapport de force: no alliance with a nation or a tribe; each
 * nation weighs its neighbours by border strength, grudge, fear of the
 * conqueror, fatigue and lessons, by temperament.
 */

let game: Game;

/** Full-height stripes, left to right, in the order given (widths in tiles). */
async function stripes(
  difficulty: Difficulty,
  players: [string, PlayerType, number][],
): Promise<Player[]> {
  game = await setup(
    "big_plains",
    { difficulty },
    players.map(([id, type]) => playerInfo(id, type)),
  );
  const out = players.map(([id]) => game.player(id));
  let x0 = 0;
  players.forEach(([, , width], i) => {
    for (let x = x0; x < x0 + width; x++) {
      for (let y = 0; y < game.height(); y++) {
        const tile = game.ref(x, y);
        if (game.map().isLand(tile)) out[i].conquer(tile);
      }
    }
    x0 += width;
  });
  return out;
}

function behaviorOf(
  nation: Player,
  temperament: NationTemperament = "conqueror",
): NationAttackBehavior {
  const random = new PseudoRandom(5);
  const emoji = new NationEmojiBehavior(random, game, nation);
  return new NationAttackBehavior(
    random,
    game,
    nation,
    0, // triggerRatio
    0.2, // reserveRatio
    0.1, // expandRatio
    new NationStance(random, game, nation, temperament),
    emoji,
    new NationWarshipBehavior(random, game, nation, emoji),
  );
}

function attacksOn(spy: { mock: { calls: unknown[][] } }, target: Player) {
  return spy.mock.calls
    .map((c) => c[0])
    .filter(
      (e): e is AttackExecution =>
        e instanceof AttackExecution && e.targetID() === target.id(),
    );
}

/** `taker` takes `count` of `victim`'s tiles, nearest its own stripe. */
function take(taker: Player, victim: Player, count: number) {
  let taken = 0;
  while (taken < count) {
    const tiles = Array.from(victim.borderTiles())
      .filter((t) => game.neighbors(t).some((n) => game.owner(n) === taker))
      .slice(0, count - taken);
    if (tiles.length === 0) break;
    for (const t of tiles) taker.conquer(t);
    taken += tiles.length;
  }
  return taken;
}

describe("How many wars a nation wages", () => {
  /** nation (100 tiles wide) | a | b, each with those soldiers. */
  async function between(ours: number, theirs: number) {
    const [nation, a, b, tribe] = await stripes(Difficulty.Hard, [
      ["nation", PlayerType.Nation, 80],
      ["a", PlayerType.Nation, 40],
      ["b", PlayerType.Human, 40],
      ["tribe", PlayerType.Bot, 40],
    ]);
    nation.setTroops(ours);
    a.setTroops(theirs);
    b.setTroops(theirs);
    const stance = new NationStance(
      new PseudoRandom(5),
      game,
      nation,
      "conqueror",
    );
    return { nation, a, b, tribe, stance };
  }

  it("one: at war with one, it leaves the others in peace", async () => {
    const { nation, a, b, stance } = await between(500_000, 200_000);
    expect(stance.mayWage(a)).toBe(true);
    expect(stance.mayWage(b)).toBe(true);
    nation.createAttack(a, 100_000, null, new Set());
    expect(stance.mayWage(a)).toBe(true);
    expect(stance.mayWage(b)).toBe(false);
  });

  it("not even at the one who attacks it meanwhile: it defends", async () => {
    const { nation, a, b, stance } = await between(500_000, 200_000);
    nation.createAttack(a, 100_000, null, new Set());
    b.createAttack(nation, 50_000, null, new Set());
    expect(stance.mayWage(b)).toBe(false);
  });

  it("two when it has twice as many as both together, never three", async () => {
    const { nation, a, b, stance } = await between(1_000_000, 200_000);
    nation.createAttack(a, 100_000, null, new Set());
    expect(stance.mayWage(b)).toBe(true);
    nation.createAttack(b, 100_000, null, new Set());
    expect(stance.mayWage(a)).toBe(true);
    const third = game.addPlayer(playerInfo("third", PlayerType.Nation));
    third.setTroops(1_000);
    expect(stance.mayWage(third)).toBe(false);
  });

  it("tribes don't count", async () => {
    const { nation, a, tribe, stance } = await between(500_000, 200_000);
    nation.createAttack(tribe, 100_000, null, new Set());
    expect(stance.mayWage(a)).toBe(true);
  });
});

describe("Alliances are between people only", () => {
  it.each([PlayerType.Nation, PlayerType.Bot])(
    "a person can't ally with a %s, nor it with them",
    async (type) => {
      const [human, other] = await stripes(Difficulty.Easy, [
        ["human", PlayerType.Human, 100],
        ["other", type, 100],
      ]);
      expect(human.canSendAllianceRequest(other)).toBe(false);
      expect(other.canSendAllianceRequest(human)).toBe(false);
      game.addExecution(new AllianceRequestExecution(human, other.id()));
      game.addExecution(new AllianceRequestExecution(other, human.id()));
      game.executeNextTick();
      game.executeNextTick();
      expect(human.isAlliedWith(other)).toBe(false);
    },
  );

  it("two nations can't ally", async () => {
    const [a, b] = await stripes(Difficulty.Easy, [
      ["a", PlayerType.Nation, 100],
      ["b", PlayerType.Nation, 100],
    ]);
    expect(a.canSendAllianceRequest(b)).toBe(false);
  });

  it("two people still can", async () => {
    const [a, b] = await stripes(Difficulty.Easy, [
      ["a", PlayerType.Human, 100],
      ["b", PlayerType.Human, 100],
    ]);
    expect(a.canSendAllianceRequest(b)).toBe(true);
    game.addExecution(new AllianceRequestExecution(a, b.id()));
    game.executeNextTick();
    game.addExecution(new AllianceRequestExecution(b, a.id()));
    game.executeNextTick();
    expect(a.isAlliedWith(b)).toBe(true);
  });
});

describe("Conquest ledger", () => {
  it("remembers land taken for good, and lately with a grudge halving every 5 minutes", () => {
    const ledger = new ConquestLedger();
    for (let i = 0; i < 100; i++) ledger.record(2, 1, 0);
    expect(ledger.recentTaken(1, 2, 0)).toBe(100);
    expect(ledger.totalTaken(1, 2)).toBe(100);
    expect(ledger.recentTaken(1, 2, 3000)).toBeCloseTo(50, 6);
    expect(ledger.recentSeized(2, 6000)).toBeCloseTo(25, 6);
    expect(ledger.totalTaken(1, 2)).toBe(100);
    // Nothing the other way round
    expect(ledger.recentTaken(2, 1, 6000)).toBe(0);
  });

  it("names whoever took the most land lately", () => {
    const ledger = new ConquestLedger();
    for (let i = 0; i < 30; i++) ledger.record(3, 1, 0);
    for (let i = 0; i < 50; i++) ledger.record(4, 2, 0);
    expect(ledger.topConqueror(100)?.smallID).toBe(4);
    ledger.forget(4);
    expect(ledger.topConqueror(100)?.smallID).toBe(3);
  });

  it("survives a snapshot", () => {
    const ledger = new ConquestLedger();
    for (let i = 0; i < 40; i++) ledger.record(2, 1, 0);
    const copy = new ConquestLedger();
    copy.restoreSnapshot(ledger.snapshot());
    expect(copy.recentTaken(1, 2, 1500)).toBe(ledger.recentTaken(1, 2, 1500));
    expect(copy.totalTaken(1, 2)).toBe(40);
  });

  it("counts every tile a player takes from another, and no free land", async () => {
    const [a, b] = await stripes(Difficulty.Easy, [
      ["a", PlayerType.Nation, 50],
      ["b", PlayerType.Nation, 50],
    ]);
    const taken = take(a, b, 25);
    expect(taken).toBe(25);
    expect(game.conquests().totalTaken(b.smallID(), a.smallID())).toBe(25);
    a.conquer(game.ref(150, 10));
    expect(game.conquests().recentSeized(a.smallID(), game.ticks())).toBe(25);
  });
});

describe("Temperaments", () => {
  it("are drawn by the difficulty's mix: Easy mostly builders and guardians, Impossible mostly conquerors and opportunists", async () => {
    const count = async (difficulty: Difficulty) => {
      const [nation] = await stripes(difficulty, [
        ["n", PlayerType.Nation, 10],
      ]);
      const random = new PseudoRandom(11);
      const tally: Record<string, number> = {};
      for (let i = 0; i < 400; i++) {
        const t = new NationStance(random, game, nation).temperament();
        tally[t] = (tally[t] ?? 0) + 1;
      }
      return tally;
    };
    const easy = await count(Difficulty.Easy);
    const impossible = await count(Difficulty.Impossible);
    expect(easy.builder + easy.guardian).toBeGreaterThan(250);
    expect(impossible.conqueror + impossible.opportunist).toBeGreaterThan(280);
    for (const t of TEMPERAMENTS) {
      expect(easy[t]).toBeGreaterThan(0);
      expect(impossible[t]).toBeGreaterThan(0);
    }
  });
});

describe("Grudge", () => {
  // left | nation | right, the two neighbors alike
  async function setupTwins() {
    const [left, nation, right] = await stripes(Difficulty.Medium, [
      ["left", PlayerType.Nation, 60],
      ["nation", PlayerType.Nation, 80],
      ["right", PlayerType.Nation, 60],
    ]);
    nation.setTroops(600_000);
    left.setTroops(60_000);
    right.setTroops(60_000);
    return { left, nation, right };
  }

  it("goes after the neighbor that took its land", async () => {
    const { left, nation, right } = await setupTwins();
    const behavior = behaviorOf(nation, "guardian");
    take(right, nation, 600);
    expect(behavior["stance"].grudge(right)).toBeGreaterThanOrEqual(1);
    expect(behavior["stance"].grudge(left)).toBe(0);
    const spy = vi.spyOn(game, "addExecution");
    behavior.maybeAttack();
    expect(attacksOn(spy, right)).toHaveLength(1);
    expect(attacksOn(spy, left)).toHaveLength(0);
  });

  it("a guardian wronged by no one starts no war", async () => {
    const { left, nation, right } = await setupTwins();
    // Neighbors about as strong at the border as what it could send
    left.setTroops(300_000);
    right.setTroops(300_000);
    const behavior = behaviorOf(nation, "guardian");
    const spy = vi.spyOn(game, "addExecution");
    behavior.maybeAttack();
    expect(attacksOn(spy, right)).toHaveLength(0);
    expect(attacksOn(spy, left)).toHaveLength(0);
  });
});

describe("Fatigue", () => {
  it("a nation that threw its army into wars lately starts no new one, then rests", async () => {
    const [nation, weak] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["weak", PlayerType.Nation, 100],
    ]);
    nation.setTroops(500_000);
    weak.setTroops(5_000);
    const behavior = behaviorOf(nation);
    const stance: NationStance = behavior["stance"];
    stance.noteWar(weak, game.config().maxTroops(nation) * 3, 0);
    expect(stance.tired()).toBe(true);
    let spy = vi.spyOn(game, "addExecution");
    behavior["weighNeighbours"]([weak]);
    expect(attacksOn(spy, weak)).toHaveLength(0);
    spy.mockRestore();

    // Fatigue halves every 2 minutes
    vi.spyOn(game, "ticks").mockReturnValue(game.ticks() + 600 * 8);
    expect(stance.tired()).toBe(false);
    spy = vi.spyOn(game, "addExecution");
    behavior["weighNeighbours"]([weak]);
    expect(attacksOn(spy, weak)).toHaveLength(1);
  });
});

describe("Lessons", () => {
  it("a war that took nothing keeps the nation off that neighbor, for the difficulty's minutes", async () => {
    const [nation, tough] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["tough", PlayerType.Nation, 100],
    ]);
    const behavior = behaviorOf(nation);
    const stance: NationStance = behavior["stance"];
    const start = game.ticks();
    stance.noteWar(tough, 10_000, 500);
    // The war ends: no attack of ours runs, and nothing was taken
    const ticks = vi.spyOn(game, "ticks").mockReturnValue(start + 100);
    stance.refresh();
    expect(stance.inLesson(tough)).toBe(true);
    expect(behavior.shouldAttack(tough)).toBe(false);
    // Unless it attacks us
    tough.createAttack(nation, 1_000, null, new Set());
    expect(behavior.shouldAttack(tough)).toBe(true);

    const minutes = DIFFICULTY_DIALS[Difficulty.Medium].lessonMinutes;
    ticks.mockReturnValue(start + 100 + minutes * 600);
    expect(stance.inLesson(tough)).toBe(false);
  });

  it("a war that took the land it planned teaches nothing", async () => {
    const [nation, soft] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["soft", PlayerType.Nation, 100],
    ]);
    const stance = new NationStance(new PseudoRandom(1), game, nation);
    const start = game.ticks();
    stance.noteWar(soft, 10_000, 100);
    take(nation, soft, 80);
    vi.spyOn(game, "ticks").mockReturnValue(start + 100);
    stance.refresh();
    expect(stance.inLesson(soft)).toBe(false);
  });
});

describe("Wars are counted for what they are", () => {
  async function pair(difficulty = Difficulty.Hard, other = PlayerType.Nation) {
    const [nation, weak] = await stripes(difficulty, [
      ["nation", PlayerType.Nation, 100],
      ["weak", other, 100],
    ]);
    nation.setTroops(500_000);
    weak.setTroops(5_000);
    const behavior = behaviorOf(nation);
    const stance: NationStance = behavior["stance"];
    return { nation, weak, behavior, stance };
  }

  it("the opening truce starts none, so it teaches nothing", async () => {
    const { weak, behavior, stance } = await pair();
    (game.config() as TestConfig).setNationSpawnImmunityDuration(10_000);
    expect(weak.isImmune()).toBe(true);
    behavior["weighNeighbours"]([weak]);
    expect(stance.atWarWith(weak)).toBe(false);
    expect(stance.tiredness()).toBe(0);

    (game.config() as TestConfig).setNationSpawnImmunityDuration(0);
    behavior["weighNeighbours"]([weak]);
    expect(stance.atWarWith(weak)).toBe(true);
  });

  it("a column that gathers is one blow, however often the order is given again", async () => {
    const { nation, weak, behavior, stance } = await pair();
    game.addExecution(new ArmyFieldExecution());
    for (let i = 0; i < 20; i++) game.executeNextTick();
    const field = armyField(game)!;
    // The whole army stands far from that border
    const far = game.ref(4, 50);
    field.deposit(nation, far, field.take(nation, far, 1e9, 1e6));

    behavior["weighNeighbours"]([weak]);
    game.executeNextTick();
    expect(field.gathering(nation, weak.smallID())).toBe(true);
    const once = stance.tiredness();
    expect(once).toBeGreaterThan(0);
    for (let i = 0; i < 3; i++) behavior["weighNeighbours"]([weak]);
    expect(stance.tiredness()).toBe(once);
  });

  it("one goes on while its boats are at sea, and counts among those at war with a person", async () => {
    const { nation, weak, stance } = await pair(
      Difficulty.Hard,
      PlayerType.Human,
    );
    const start = game.ticks();
    stance.noteWar(weak, 10_000, 500);
    const boat = nation.buildUnit(UnitType.TransportShip, game.ref(99, 50), {
      troops: 10_000,
      targetTile: game.ref(150, 50),
    });
    const other = behaviorOf(weak);
    expect(other["nationsAtWarWith"](weak)).toBe(1);
    vi.spyOn(game, "ticks").mockReturnValue(start + 100);
    stance.refresh();
    expect(stance.atWarWith(weak)).toBe(true);
    // Sunk: the war is over, and it took nothing
    boat.delete(false);
    expect(other["nationsAtWarWith"](weak)).toBe(0);
    stance.refresh();
    expect(stance.atWarWith(weak)).toBe(false);
    expect(stance.inLesson(weak)).toBe(true);
  });
});

describe("Grace for a person", () => {
  it.each([
    [Difficulty.Easy, 12],
    [Difficulty.Medium, 6],
    [Difficulty.Hard, 4],
  ])(
    "%s: no war on a person before minute %i, unless they wronged it",
    async (difficulty, minutes) => {
      const [nation, human] = await stripes(difficulty, [
        ["nation", PlayerType.Nation, 100],
        ["human", PlayerType.Human, 100],
      ]);
      const behavior = behaviorOf(nation);
      const clock = vi.spyOn(game, "elapsedGameSeconds");
      clock.mockReturnValue(minutes * 60 - 30);
      expect(behavior.shouldAttack(human)).toBe(false);
      clock.mockReturnValue(minutes * 60);
      expect(behavior.shouldAttack(human)).toBe(true);

      clock.mockReturnValue(60);
      take(human, nation, 200);
      expect(behavior.shouldAttack(human)).toBe(true);
    },
  );

  it("a first strike on a person sends no more than the difficulty allows", async () => {
    const [nation, human] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 120],
      ["human", PlayerType.Human, 80],
    ]);
    // Before minute 10, when a person who takes no land becomes prey
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(9 * 60);
    nation.setTroops(game.config().maxTroops(nation));
    human.setTroops(1_000);
    const behavior = behaviorOf(nation);
    const spy = vi.spyOn(game, "addExecution");
    behavior["weighNeighbours"]([human]);
    const [attack] = attacksOn(spy, human);
    expect(attack).toBeDefined();
    expect(attack["startTroops"]).toBeLessThanOrEqual(
      nation.troops() * DIFFICULTY_DIALS[Difficulty.Medium].atPerson + 1,
    );
    // What is out already counts: no more than that share of the army at once.
    const army = nation.troops();
    const out = Math.round(army * 0.2);
    nation.createAttack(human, out, null, new Set());
    nation.setTroops(army - out);
    const later = behaviorOf(nation);
    expect(later["leftFor"](human)).toBeCloseTo(army * 0.1, -2);
    expect(later["leftFor"](nation)).toBe(Infinity);
  });
});

describe("A peace with a neighbour", () => {
  // prize | nation | other: the prize is the better war of the two
  async function between(other: PlayerType) {
    const [prize, nation, second] = await stripes(Difficulty.Medium, [
      ["prize", PlayerType.Nation, 90],
      ["nation", PlayerType.Nation, 70],
      ["second", other, 40],
    ]);
    // Past the grace a person gets
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(9 * 60);
    nation.setTroops(game.config().maxTroops(nation));
    prize.setTroops(2_000);
    second.setTroops(2_000);
    const behavior = behaviorOf(nation);
    const spy = vi.spyOn(game, "addExecution");
    /** Whom it goes after when it decides, over a few rounds (it misjudges some). */
    const attacked = () => {
      spy.mockClear();
      for (let i = 0; i < 10; i++) behavior.maybeAttack();
      return [prize, second]
        .filter((p) => attacksOn(spy, p).length > 0)
        .map((p) => p.name());
    };
    const peace = (a: Player, b: Player) =>
      game.wars().sign(a, b, game.ticks(), game.ticks() + PEACE_TICKS);
    return { prize, nation, second, behavior, attacked, peace };
  }

  it("a person does not pay for it: the nation waits for the war it wants", async () => {
    const { prize, nation, attacked, peace } = await between(PlayerType.Human);
    expect(attacked()[0]).toBe("prize");
    peace(nation, prize);
    const later = game.ticks() + 1_200;
    expect(attacked()).toEqual([]);
    // Once the person is the better war, they are a target like any other,
    // but not in the first two minutes of that peace.
    take(nation, prize, prize.numTilesOwned() - 1_000);
    expect(attacked()).toEqual([]);
    vi.spyOn(game, "ticks").mockReturnValue(later);
    expect(attacked()).toEqual(["second"]);
  });

  it("another nation is fair game meanwhile", async () => {
    const { prize, nation, attacked, peace } = await between(PlayerType.Nation);
    peace(nation, prize);
    expect(attacked()).toEqual(["second"]);
  });

  it("does not empty that border: the troops it keeps home stay the same", async () => {
    const { prize, nation, second, behavior, peace } = await between(
      PlayerType.Nation,
    );
    prize.setTroops(100_000);
    const kept = behavior["neighborTroopCap"](second);
    expect(kept).toBeLessThan(behavior["homeTroops"]());
    peace(nation, prize);
    expect(behavior["neighborTroopCap"](second)).toBe(kept);
  });
});

describe("The troops sent at a person", () => {
  it.each([
    [Difficulty.Easy, 1],
    [Difficulty.Medium, 1],
    [Difficulty.Hard, 0.8],
    [Difficulty.Impossible, 0.8],
  ])("on %s are %f of those sent at a nation", async (difficulty, share) => {
    const [nation, human, other] = await stripes(difficulty, [
      ["nation", PlayerType.Nation, 100],
      ["human", PlayerType.Human, 50],
      ["other", PlayerType.Nation, 50],
    ]);
    nation.setTroops(500_000);
    human.setTroops(10_000);
    other.setTroops(10_000);
    const behavior = behaviorOf(nation);
    const at = (target: Player) =>
      behavior["calculateAttackTroops"](target, () => 100_000)!;
    // Before minute 10 nobody is prey
    const clock = vi.spyOn(game, "elapsedGameSeconds");
    clock.mockReturnValue(9 * 60);
    expect(at(human) / at(other)).toBeCloseTo(share);
    // Idle ever since, the person gets them all
    clock.mockReturnValue(15 * 60);
    expect(at(human)).toBe(at(other));
  });

  it.each([
    [Difficulty.Medium, 1, 1],
    [Difficulty.Hard, 0.8, 0.8],
    [Difficulty.Impossible, 0.8, 0.5],
  ])(
    "on %s they go from %f to %f of them at minute 20",
    async (difficulty, before, share) => {
      const [nation, human, other] = await stripes(difficulty, [
        ["nation", PlayerType.Nation, 100],
        ["human", PlayerType.Human, 50],
        ["other", PlayerType.Nation, 50],
      ]);
      nation.setTroops(500_000);
      human.setTroops(10_000);
      other.setTroops(10_000);
      const behavior = behaviorOf(nation);
      // Someone who takes land is no prey, whatever the minute
      vi.spyOn(game.conquests(), "recentSeized").mockReturnValue(10_000);
      const at = (target: Player) =>
        behavior["calculateAttackTroops"](target, () => 100_000)!;
      const clock = vi.spyOn(game, "elapsedGameSeconds");
      clock.mockReturnValue(20 * 60 - 1);
      expect(at(human) / at(other)).toBeCloseTo(before);
      clock.mockReturnValue(20 * 60);
      expect(at(human) / at(other)).toBeCloseTo(share);
    },
  );
});

describe("A person who just made peace", () => {
  it("gets a respite: nobody takes the place of the nation they signed with", async () => {
    const [small, human, giant] = await stripes(Difficulty.Medium, [
      ["small", PlayerType.Nation, 40],
      ["human", PlayerType.Human, 60],
      ["giant", PlayerType.Nation, 100],
    ]);
    // Past the grace a person gets, before they can be taken for prey
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(9 * 60);
    const behavior = behaviorOf(giant);
    expect(behavior.shouldAttack(human)).toBe(true);
    // On Medium, one nation at a time.
    const war = small.createAttack(human, 1_000, null, new Set());
    expect(behavior.shouldAttack(human)).toBe(false);
    war.delete();
    const signed = game.ticks();
    game.wars().sign(small, human, signed, signed + PEACE_TICKS);
    expect(behavior.shouldAttack(human)).toBe(false);
    // Whoever they attack still answers.
    const mine = human.createAttack(giant, 1_000, null, new Set());
    expect(behavior.shouldAttack(human)).toBe(true);
    mine.delete();
    // It lasts two minutes, not the whole peace.
    vi.spyOn(game, "ticks").mockReturnValue(signed + 1_199);
    expect(behavior.shouldAttack(human)).toBe(false);
    vi.spyOn(game, "ticks").mockReturnValue(signed + 1_200);
    expect(behavior.shouldAttack(human)).toBe(true);
  });
});

describe("A nation that just made peace with another", () => {
  it("starts no war on a person with the army it freed, but answers one", async () => {
    const [other, nation, human] = await stripes(Difficulty.Impossible, [
      ["other", PlayerType.Nation, 60],
      ["nation", PlayerType.Nation, 80],
      ["human", PlayerType.Human, 60],
    ]);
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(9 * 60);
    const behavior = behaviorOf(nation);
    expect(behavior.shouldAttack(human)).toBe(true);
    const signed = game.ticks();
    game.wars().sign(nation, other, signed, signed + PEACE_TICKS);
    expect(behavior.shouldAttack(human)).toBe(false);
    const theirs = human.createAttack(nation, 1_000, null, new Set());
    expect(behavior.shouldAttack(human)).toBe(true);
    theirs.delete();
    // A war it was already fighting goes on.
    const atWar = vi.spyOn(behavior["stance"], "atWarWith");
    atWar.mockReturnValue(true);
    expect(behavior.shouldAttack(human)).toBe(true);
    atWar.mockReturnValue(false);
    expect(behavior.shouldAttack(human)).toBe(false);
    vi.spyOn(game, "ticks").mockReturnValue(signed + 1_200);
    expect(behavior.shouldAttack(human)).toBe(true);
  });
});

describe("A person who takes no land", () => {
  const strike = async (minute: number) => {
    const [nation, human] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["human", PlayerType.Human, 100],
    ]);
    vi.spyOn(game, "elapsedGameSeconds").mockReturnValue(minute * 60);
    nation.setTroops(game.config().maxTroops(nation));
    human.setTroops(game.config().maxTroops(human));
    const behavior = behaviorOf(nation);
    const spy = vi.spyOn(game, "addExecution");
    // Some rounds are misjudged on Medium (carelessness)
    for (let i = 0; i < 10; i++) behavior["weighNeighbours"]([human]);
    return attacksOn(spy, human).length > 0;
  };

  it("is left alone behind a full army at first, then attacked", async () => {
    expect(await strike(9)).toBe(false);
    expect(await strike(30)).toBe(true);
  });
});

describe("Moods toward a person", () => {
  it("at war, vengeful, watching, afraid, calm", async () => {
    const [nation, human] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["human", PlayerType.Human, 100],
    ]);
    nation.setTroops(100_000);
    human.setTroops(100_000);
    const stance = new NationStance(new PseudoRandom(1), game, nation);
    expect(nationStance(game, nation)).toBe(stance);
    expect(stance.mood(human)).toBe("calm");

    stance.eye(human);
    expect(stance.mood(human)).toBe("watching");

    human.setTroops(1_000_000);
    vi.spyOn(game, "ticks").mockReturnValue(game.ticks() + 1_000);
    expect(stance.mood(human)).toBe("afraid");

    take(human, nation, 1_000);
    expect(stance.mood(human)).toBe("vengeful");

    nation.createAttack(human, 1_000, null, new Set());
    expect(stance.mood(human)).toBe("atWar");

    expect(stance.view().moods[human.smallID()]).toBe("atWar");
    expect(stance.view().temperament).toBe(stance.temperament());
  });
});

describe("The feared conqueror", () => {
  it("a person who takes a lot of land from others is told the nations fear them, once", async () => {
    const [nation, human] = await stripes(Difficulty.Medium, [
      ["nation", PlayerType.Nation, 100],
      ["human", PlayerType.Human, 100],
    ]);
    const stance = new NationStance(new PseudoRandom(1), game, nation);
    const messages = vi.spyOn(game, "displayMessage");
    stance.refresh();
    expect(messages).not.toHaveBeenCalled();
    expect(stance.fear(human)).toBe(0);

    take(human, nation, 700);
    stance.refresh();
    stance.refresh();
    expect(stance.fear(human)).toBeGreaterThanOrEqual(1);
    expect(messages).toHaveBeenCalledTimes(1);
    expect(messages).toHaveBeenCalledWith(
      "events_display.feared_conqueror",
      MessageType.WORLD_EVENT,
      human.id(),
    );
  });
});

describe("Random landings keep the rules", () => {
  // The nation's coast to the north, a person's across a strait to the south
  function strait(difficulty: Difficulty) {
    const width = 30;
    const height = 20;
    const grid: string[] = [];
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) grid.push(y < 7 || y > 12 ? L : W);
    }
    const g = createGame({ width, height, grid }, { difficulty });
    g.endSpawnPhase();
    const nation = g.addPlayer(
      new PlayerInfo("nation", PlayerType.Nation, null, "nation_id"),
    );
    const human = g.addPlayer(
      new PlayerInfo("human", PlayerType.Human, null, "human_id"),
    );
    g.map().forEachTile((t) => {
      if (!g.map().isLand(t)) return;
      (g.y(t) < 7 ? nation : human).conquer(t);
    });
    nation.setTroops(200_000);
    human.setTroops(10_000);
    game = g;
    const behavior = behaviorOf(nation);
    const spy = vi.spyOn(g, "addExecution");
    const landingsOnHuman = () =>
      spy.mock.calls
        .map((c) => c[0])
        .filter(
          (e) =>
            e instanceof TransportShipExecution && g.owner(e["ref"]) === human,
        ).length;
    return { g, behavior, landingsOnHuman };
  }

  it("sends no random boat at a person in grace, then may once it ends", () => {
    const { g, behavior, landingsOnHuman } = strait(Difficulty.Medium);
    for (let i = 0; i < 40; i++) behavior["attackWithRandomBoat"]();
    expect(landingsOnHuman()).toBe(0);

    const graceEnd = DIFFICULTY_DIALS[Difficulty.Medium].graceMinutes * 60 + 1;
    vi.spyOn(g, "elapsedGameSeconds").mockReturnValue(graceEnd);
    for (let i = 0; i < 40; i++) behavior["attackWithRandomBoat"]();
    expect(landingsOnHuman()).toBeGreaterThan(0);
  });
});
