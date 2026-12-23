import {
  Difficulty,
  Nation,
  PlayerType,
  Relation,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  PeaceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import {
  PEACE_OFFER_TICKS,
  PEACE_RETRY_TICKS,
  PEACE_TICKS,
} from "@sovnation/engine-lib/game/Balance";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import {
  answerOffers,
  peaceInfo,
  seekPeace,
  weighPeace,
} from "@sovnation/engine/execution/nation/NationPeace";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationExecution } from "@sovnation/engine/execution/NationExecution";
import { NukeExecution } from "@sovnation/engine/execution/NukeExecution";
import { PeaceOfferExecution } from "@sovnation/engine/execution/peace/PeaceOfferExecution";
import { PeaceReplyExecution } from "@sovnation/engine/execution/peace/PeaceReplyExecution";
import { TransportShipExecution } from "@sovnation/engine/execution/TransportShipExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { peaceBlock } from "@sovnation/engine/game/Peace";
import { WAR_IDLE_TICKS } from "@sovnation/engine/game/WarLedger";
import { playerInfo, setup } from "./util/Setup";
import { expectSnapshotRoundTrip } from "./util/Snapshot";

/** SovNation: peace between two countries at war, without an alliance. */

let game: Game;
let seen: PeaceUpdate[] = [];

async function stripes(
  players: [string, PlayerType, number][],
  difficulty = Difficulty.Medium,
): Promise<Player[]> {
  game = await setup(
    "big_plains",
    { difficulty, infiniteGold: true, instantBuild: true },
    players.map(([id, type]) => playerInfo(id, type)),
  );
  seen = [];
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
    out[i].addTroops(20_000);
  });
  return out;
}

function run(ticks: number) {
  for (let i = 0; i < ticks; i++) {
    const updates = game.executeNextTick();
    seen.push(...(updates[GameUpdateType.Peace] as PeaceUpdate[]));
  }
}

const events = () => seen.map((u) => u.event);
const lastEvent = () => seen[seen.length - 1]?.event;

function attack(from: Player, to: Player, troops = 5_000) {
  game.addExecution(new AttackExecution(troops, from, to.id()));
}

function offer(from: Player, to: Player) {
  game.addExecution(new PeaceOfferExecution(from, to.id()));
}

function reply(from: Player, to: Player, accept: boolean) {
  game.addExecution(new PeaceReplyExecution(from.id(), to, accept));
}

const HUMAN = PlayerType.Human;
const NATION = PlayerType.Nation;

describe("War ledger", () => {
  it("opens a war with the first attack, counts the land and closes it once idle", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    expect(game.wars().atWar(a, b)).toBe(false);
    attack(a, b);
    run(30);
    const war = game.wars().between(a, b)!;
    expect(war.startedBy).toBe(a.smallID());
    expect(war.takenByA).toBeGreaterThan(0);
    expect(game.wars().between(b, a)!.takenByB).toBe(war.takenByA);
    expect(game.wars().enemiesOf(b)).toEqual([a.smallID()]);

    for (const x of a.outgoingAttacks()) x.delete();
    run(WAR_IDLE_TICKS - 20);
    expect(game.wars().atWar(a, b)).toBe(true);
    expect(events()).toEqual([]);
    run(40);
    expect(game.wars().atWar(a, b)).toBe(false);
    // Both are told, once.
    expect(events()).toEqual(["faded"]);
    expect([seen[0].from, seen[0].to].sort()).toEqual(
      [a.smallID(), b.smallID()].sort(),
    );
  });

  it("says nothing of a war that never was one, nor of the nations'", async () => {
    const [a, b, n, m] = await stripes([
      ["a", HUMAN, 40],
      ["b", HUMAN, 40],
      ["n", NATION, 40],
      ["m", NATION, 40],
    ]);
    // One shot that took nothing.
    game.wars().hostile(a, b, game.ticks());
    attack(n, m, 20_000);
    run(30);
    expect(game.wars().between(n, m)!.takenByA).toBeGreaterThan(0);
    for (const x of n.outgoingAttacks()) x.delete();
    run(WAR_IDLE_TICKS + 40);
    expect(game.wars().atWar(a, b)).toBe(false);
    expect(game.wars().atWar(n, m)).toBe(false);
    expect(events()).toEqual([]);
  });

  it("counts whoever a bomb really hits, not only whose land it was aimed at", async () => {
    const [a, , c, tribe] = await stripes([
      ["a", HUMAN, 40],
      ["b", HUMAN, 40],
      ["c", HUMAN, 40],
      ["t", PlayerType.Bot, 40],
    ]);
    a.buildUnit(UnitType.MissileSilo, game.ref(5, 50), {});
    vi.spyOn(game.config(), "nukeMagnitudes").mockReturnValue({
      inner: 12,
      outer: 30,
    });
    // Nobody's land, between the last two.
    for (let x = 118; x < 122; x++) {
      for (let y = 48; y < 53; y++) {
        const t = game.ref(x, y);
        (game.owner(t) as Player).relinquish(t);
      }
    }
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, a, game.ref(119, 50)),
    );
    run(3);
    expect(game.wars().atWar(a, c)).toBe(true);
    expect(peaceBlock(game, c, a)).toBeNull();
    expect(game.wars().atWar(a, tribe)).toBe(false);
    // Too far to be hit.
    expect(game.wars().atWar(a, game.player("b"))).toBe(false);
  });

  it("knows no war with a tribe", async () => {
    const [a, tribe] = await stripes([
      ["a", HUMAN, 60],
      ["t", PlayerType.Bot, 60],
    ]);
    attack(a, tribe);
    run(5);
    expect(a.outgoingAttacks()).toHaveLength(1);
    expect(game.wars().atWar(a, tribe)).toBe(false);
    expect(peaceInfo(game, a, tribe)).toBeUndefined();
  });

  it("takes a boat and a bomb for acts of war", async () => {
    const [a, b, c] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
      ["c", HUMAN, 60],
    ]);
    a.buildUnit(UnitType.MissileSilo, game.ref(5, 50), {});
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, a, game.ref(150, 50)),
    );
    run(3);
    expect(game.wars().atWar(a, c)).toBe(true);
    b.buildUnit(UnitType.TransportShip, game.ref(70, 50), {
      troops: 100,
      targetTile: game.ref(150, 60),
    });
    expect(game.wars().atWar(c, b)).toBe(true);
  });
});

describe("Peace between two people", () => {
  it("can only be offered at war, and stops both attacks once accepted", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    offer(a, b);
    run(2);
    expect(events()).toEqual([]);
    expect(peaceBlock(game, a, b)?.block).toBe("not_at_war");

    attack(a, b);
    run(5);
    offer(b, a);
    run(2);
    expect(events()).toEqual(["offer"]);
    expect(peaceBlock(game, b, a)?.block).toBe("waiting");
    expect(peaceInfo(game, a, b)?.offered).toBe(true);

    const troops = a.troops() + a.outgoingAttacks()[0].troops();
    reply(b, a, true);
    run(3);
    expect(events()).toEqual(["offer", "signed"]);
    expect(a.outgoingAttacks()).toHaveLength(0);
    // Its troops are home, none lost to a retreat.
    expect(a.troops()).toBeGreaterThan(troops * 0.97);
    expect(game.wars().atWar(a, b)).toBe(false);
    expect(a.isAlliedWith(b)).toBe(false);
    expect(a.relation(b)).toBeGreaterThanOrEqual(Relation.Neutral);
    expect(b.relation(a)).toBeGreaterThanOrEqual(Relation.Neutral);
    expect(a.canTrade(b)).toBe(true);
  });

  it("holds until its time is up, then war is possible again", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    attack(a, b);
    run(3);
    offer(a, b);
    run(2);
    reply(a, b, true);
    run(2);
    expect(a.canAttackPlayer(b)).toBe(false);
    expect(b.canAttackPlayer(a)).toBe(false);
    attack(a, b);
    attack(b, a);
    run(3);
    expect(a.outgoingAttacks()).toHaveLength(0);
    expect(b.outgoingAttacks()).toHaveLength(0);

    run(PEACE_TICKS - 20);
    expect(a.canAttackPlayer(b)).toBe(false);
    run(30);
    expect(lastEvent()).toBe("over");
    expect(a.canAttackPlayer(b)).toBe(true);
    attack(a, b);
    run(2);
    expect(a.outgoingAttacks()).toHaveLength(1);
  });

  it("takes two offers that cross for an agreement", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    attack(a, b);
    run(3);
    offer(a, b);
    offer(b, a);
    run(2);
    expect(events()).toEqual(["offer", "signed"]);
  });

  it("goes on after a no, and cannot be asked again at once", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    attack(a, b, 15_000);
    run(3);
    offer(b, a);
    run(1);
    reply(b, a, false);
    run(2);
    expect(events()).toEqual(["offer", "refused"]);
    expect(a.outgoingAttacks()).toHaveLength(1);
    offer(b, a);
    run(2);
    expect(peaceBlock(game, b, a)?.block).toBe("refused");
    expect(events()).toHaveLength(2);
    // The other may still offer it.
    expect(peaceBlock(game, a, b)).toBeNull();
    run(PEACE_RETRY_TICKS);
    offer(b, a);
    run(2);
    expect(lastEvent()).toBe("offer");
    run(PEACE_OFFER_TICKS + 10);
    expect(lastEvent()).toBe("expired");
  });

  it("nobody answers an offer that was never made", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    attack(a, b);
    run(3);
    reply(a, b, true);
    run(2);
    expect(events()).toEqual([]);
    expect(game.wars().atPeace(a, b)).toBe(false);
  });

  it("takes the bombs in flight out of the sky and lets none leave after", async () => {
    const [a, b, c] = await stripes([
      ["a", HUMAN, 40],
      ["b", HUMAN, 80],
      ["c", HUMAN, 60],
    ]);
    a.buildUnit(UnitType.MissileSilo, game.ref(5, 50), {});
    a.buildUnit(UnitType.MissileSilo, game.ref(5, 90), {});
    b.buildUnit(UnitType.City, game.ref(90, 50), {});
    b.buildUnit(UnitType.City, game.ref(119, 90), {});
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, a, game.ref(90, 50)),
    );
    run(2);
    expect(a.units(UnitType.AtomBomb)).toHaveLength(1);
    offer(b, a);
    run(1);
    reply(b, a, true);
    run(2);
    expect(a.units(UnitType.AtomBomb)).toHaveLength(0);
    // Neither at them, nor at a neighbour of theirs so close it hurts them.
    expect(a.canBuild(UnitType.AtomBomb, game.ref(90, 50))).toBe(false);
    const before = b.numTilesOwned();
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, a, game.ref(120, 90)),
    );
    run(3);
    expect(a.units(UnitType.AtomBomb)).toHaveLength(0);
    expect(b.numTilesOwned()).toBe(before);
    // Far from them, it leaves.
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, a, game.ref(175, 90)),
    );
    run(3);
    expect(a.units(UnitType.AtomBomb)).toHaveLength(1);
    expect(c.isAlive()).toBe(true);
  });

  it("sends the boats under way back with their troops", async () => {
    game = await setup("half_land_half_ocean", { infiniteTroops: false }, [
      playerInfo("a", HUMAN),
      playerInfo("b", HUMAN),
    ]);
    seen = [];
    const [a, b] = [game.player("a"), game.player("b")];
    const shores: number[] = [];
    game.map().forEachTile((t) => {
      if (game.isShore(t) && game.isLand(t)) shores.push(t);
    });
    a.conquer(shores[0]);
    b.conquer(shores[shores.length - 1]);
    a.addTroops(1_000);
    b.addTroops(1_000);
    game.addExecution(
      new TransportShipExecution(a, shores[shores.length - 1], 500),
    );
    run(2);
    expect(a.units(UnitType.TransportShip)).toHaveLength(1);
    offer(b, a);
    run(1);
    reply(b, a, true);
    run(60);
    expect(a.units(UnitType.TransportShip)).toHaveLength(0);
    expect(b.numTilesOwned()).toBe(1);
    expect(a.troops()).toBeGreaterThan(900);
  });

  it("is saved with the game: the war, the offer and the peace", async () => {
    const [a, b, c, d] = await stripes([
      ["a", HUMAN, 40],
      ["b", HUMAN, 40],
      ["c", HUMAN, 40],
      ["d", HUMAN, 40],
    ]);
    attack(a, b);
    attack(c, d);
    run(3);
    offer(a, b);
    offer(c, d);
    run(2);
    reply(c, d, true);
    run(2);
    expect(game.wars().offersTo(b)).toHaveLength(1);
    expect(game.wars().atPeace(c, d)).toBe(true);
    await expectSnapshotRoundTrip(game, "big_plains", 40);
  });

  it("does not outlive a country, and gives way to an alliance", async () => {
    const [a, b] = await stripes([
      ["a", HUMAN, 60],
      ["b", HUMAN, 60],
    ]);
    attack(a, b);
    run(3);
    a.createAllianceRequest(b)!.accept();
    run(20);
    expect(game.wars().atWar(a, b)).toBe(false);
    expect(peaceInfo(game, a, b)).toBeUndefined();
  });
});

describe("What a nation makes of a peace", () => {
  const mind = (
    me: Player,
    other: Player,
    temperament: Parameters<typeof stanceOf>[1] = "opportunist",
  ) => weighPeace(game, me, other, stanceOf(me, temperament));

  const stances = new Map<Player, NationStance>();
  function stanceOf(
    me: Player,
    temperament: "conqueror" | "builder" | "opportunist" | "guardian",
  ) {
    const known = stances.get(me);
    if (known?.temperament() === temperament) return known;
    const stance = new NationStance(new PseudoRandom(5), game, me, temperament);
    stances.set(me, stance);
    return stance;
  }

  async function duel(
    nationWidth: number,
    humanWidth: number,
    nationTroops: number,
    humanTroops: number,
    difficulty = Difficulty.Medium,
  ) {
    const [n, h] = await stripes(
      [
        ["n", NATION, nationWidth],
        ["h", HUMAN, humanWidth],
      ],
      difficulty,
    );
    n.removeTroops(n.troops());
    n.addTroops(nationTroops);
    h.removeTroops(h.troops());
    h.addTroops(humanTroops);
    return [n, h];
  }

  /** The two at war for `minutes`, nobody gaining anything. */
  function war(a: Player, b: Player, minutes: number) {
    game.wars().hostile(a, b, game.ticks());
    const ledger = game.wars();
    for (let i = 0; i < minutes * 600; i++) {
      if (i % 100 === 0) ledger.hostile(a, b, game.ticks());
      run(1);
    }
  }

  it("a far stronger one says no, one far weaker says yes", async () => {
    const [n, h] = await duel(120, 40, 900_000, 100_000);
    war(n, h, 2);
    expect(mind(n, h).lean).toBe("closed");
    expect(mind(n, h).reason).toBe("stronger");

    const [weak, strong] = await duel(8, 24, 50_000, 450_000);
    war(strong, weak, 2);
    expect(mind(weak, strong).lean).toBe("open");
    expect(mind(weak, strong).reason).toBe("outmatched");
  });

  it("being tired is not enough for one that crushes the other", async () => {
    const [n, h] = await duel(120, 40, 900_000, 100_000);
    war(n, h, 2);
    const stance = stanceOf(n, "opportunist");
    const rested = weighPeace(game, n, h, stance).score;
    stance.noteWar(h, game.config().maxTroops(n) * 1.5, 100);
    const worn = weighPeace(game, n, h, stance);
    expect(worn.score).toBeGreaterThan(rested);
    expect(worn.lean).toBe("closed");
  });

  it("whoever strikes can't call it off the moment after", async () => {
    const [n, h] = await duel(70, 70, 400_000, 400_000);
    war(h, n, 0.1);
    expect(mind(n, h, "guardian").lean).toBe("closed");
    expect(mind(n, h, "guardian").reason).toBe("too_soon");
  });

  it("a stronger one says yes all the same once worn out, with others to fight", async () => {
    const [n, h, other] = await stripes([
      ["n", NATION, 80],
      ["h", HUMAN, 50],
      ["o", NATION, 70],
    ]);
    n.addTroops(500_000);
    h.addTroops(150_000);
    other.addTroops(400_000);
    war(n, h, 1.5);
    const before = mind(n, h, "builder").score;
    const stance = stanceOf(n, "builder");
    stance.noteWar(other, game.config().maxTroops(n) * 1.5, 100);
    game.wars().hostile(other, n, game.ticks());
    const after = weighPeace(game, n, h, stance);
    expect(after.score).toBeGreaterThan(before + 1);
    expect(after.lean).toBe("open");
    expect(after.reason).toBe("tired");
  });

  it("one that is winning goes on, one that is losing with no hope stops", async () => {
    const [n, h] = await duel(70, 70, 400_000, 400_000);
    war(n, h, 1.5);
    const even = mind(n, h).score;
    for (let i = 0; i < 3; i++) {
      for (const t of [...h.borderTiles()]) {
        if (game.neighbors(t).some((x) => game.owner(x) === n)) n.conquer(t);
      }
    }
    expect(mind(n, h).score).toBeLessThan(even);
    expect(mind(n, h).reason).toBe("winning");
  });

  it("temperament and difficulty tip the balance", async () => {
    const [n, h] = await duel(70, 70, 400_000, 400_000);
    war(n, h, 1.5);
    const conqueror = mind(n, h, "conqueror").score;
    const builder = mind(n, h, "builder").score;
    expect(builder).toBeGreaterThan(conqueror + 1);

    const [n2, h2] = await duel(
      70,
      70,
      400_000,
      400_000,
      Difficulty.Impossible,
    );
    war(n2, h2, 1.5);
    expect(mind(n2, h2, "builder").score).toBeLessThan(builder - 0.5);
  });

  it("a war that goes nowhere wears it down", async () => {
    const [n, h] = await duel(70, 70, 400_000, 400_000);
    war(n, h, 1.5);
    const early = mind(n, h).score;
    war(n, h, 6);
    expect(mind(n, h).score).toBeGreaterThan(early + 0.8);
    expect(mind(n, h).reason).toBe("stalemate");
  });

  it("never signs with its own bomb in the air", async () => {
    const [n, h] = await duel(10, 24, 60_000, 450_000);
    war(n, h, 2);
    expect(mind(n, h).score).toBeGreaterThan(0);
    n.addGold(100_000_000n);
    n.buildUnit(UnitType.MissileSilo, game.ref(5, 50), {});
    game.addExecution(
      new NukeExecution(UnitType.AtomBomb, n, game.ref(25, 50)),
    );
    run(2);
    expect(mind(n, h)).toMatchObject({ lean: "closed", reason: "bomb_sent" });
  });

  it("answers after a moment's thought, and says why", async () => {
    const [n, h] = await duel(120, 40, 900_000, 100_000);
    war(n, h, 2);
    const stance = stanceOf(n, "conqueror");
    offer(h, n);
    run(1);
    const random = new PseudoRandom(1);
    const told = vi.spyOn(game, "addUpdate");
    for (let i = 0; i < 60; i++) {
      answerOffers(game, n, stance, random);
      if (i === 10) expect(game.wars().offersTo(n)).toHaveLength(1);
      run(1);
    }
    expect(told).toHaveBeenCalledWith(
      expect.objectContaining({ event: "refused", reason: "stronger" }),
    );
  });

  it.each([Difficulty.Medium, Difficulty.Impossible])(
    "a nation trades again as soon as it has signed, until the peace is over (%s)",
    async (difficulty) => {
      const [n, h] = await duel(60, 60, 20_000, 20_000, difficulty);
      const mind = new NationExecution(
        "game1234",
        new Nation(undefined, playerInfo("n", NATION)),
      );
      mind.init(game);
      const decide = () =>
        (
          mind as unknown as { handleEmbargoesToHostileNations(): void }
        ).handleEmbargoesToHostileNations();
      n.updateRelation(h, -100);
      decide();
      expect(n.hasManualEmbargoAgainst(h)).toBe(true);

      game.wars().hostile(h, n, game.ticks());
      offer(n, h);
      run(2);
      reply(n, h, true);
      run(2);
      expect(game.wars().atPeace(n, h)).toBe(true);
      expect(n.canTrade(h)).toBe(true);

      // Hated again while the peace holds: it keeps to what it signed.
      n.updateRelation(h, -100);
      decide();
      expect(n.canTrade(h)).toBe(true);
      run(PEACE_TICKS + 10);
      expect(game.wars().atPeace(n, h)).toBe(false);
      n.updateRelation(h, -100);
      decide();
      expect(n.canTrade(h)).toBe(false);
    },
  );

  it("leaves the embargo a person chose in place", async () => {
    const [n, h] = await duel(60, 60, 20_000, 20_000);
    h.addEmbargo(n, false);
    game.wars().hostile(h, n, game.ticks());
    offer(n, h);
    run(2);
    reply(n, h, true);
    run(2);
    expect(game.wars().atPeace(n, h)).toBe(true);
    expect(h.hasEmbargoAgainst(n)).toBe(true);
  });

  it("two nations fight on longer than one facing a person", async () => {
    const pair = async (other: PlayerType) => {
      const [n, o] = await stripes([
        ["n", NATION, 6],
        ["o", other, 24],
      ]);
      n.removeTroops(n.troops() - 20_000);
      o.addTroops(430_000);
      const stance = new NationStance(new PseudoRandom(5), game, n, "builder");
      const asks = (minutes: number) => {
        war(o, n, minutes);
        seekPeace(game, n, stance);
        return game.wars().offersTo(o).length === 1;
      };
      return [asks(2), asks(2.5)];
    };
    expect(await pair(HUMAN)).toEqual([true, expect.anything()]);
    expect(await pair(NATION)).toEqual([false, true]);
  });

  it("two nations don't settle while either fights a person", async () => {
    const [n, o, h] = await stripes([
      ["n", NATION, 6],
      ["o", NATION, 24],
      ["h", HUMAN, 10],
    ]);
    n.removeTroops(n.troops() - 20_000);
    o.addTroops(430_000);
    const stance = new NationStance(new PseudoRandom(5), game, n, "builder");
    const asks = () => {
      seekPeace(game, n, stance);
      return game.wars().offersTo(o).length === 1;
    };
    war(o, n, 5);
    game.wars().hostile(h, o, game.ticks());
    expect(asks()).toBe(false);
    game.wars().sign(h, o, game.ticks(), game.ticks() + 100);
    game.wars().hostile(n, h, game.ticks());
    expect(asks()).toBe(false);
    game.wars().sign(n, h, game.ticks(), game.ticks() + 100);
    expect(asks()).toBe(true);
  });

  it("asks for peace itself when it wants out, one question at a time", async () => {
    const [n, h] = await duel(6, 24, 20_000, 450_000);
    war(h, n, 0.5);
    const stance = stanceOf(n, "builder");
    seekPeace(game, n, stance);
    expect(game.wars().offersTo(h)).toHaveLength(0); // the war is too young
    war(h, n, 1.2);
    seekPeace(game, n, stance);
    seekPeace(game, n, stance);
    expect(game.wars().offersTo(h)).toHaveLength(1);
    reply(n, h, false);
    run(2);
    seekPeace(game, n, stance);
    expect(game.wars().offersTo(h)).toHaveLength(0);
  });
});
