import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type GameUpdateViewData,
  type IceCrossingUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { shoresOf } from "@sovnation/engine-lib/game/Continents";
import { FOOT_SPAN } from "@sovnation/engine-lib/game/FootWays";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { SeasonExecution } from "@sovnation/engine/execution/SeasonExecution";
import { armyField } from "@sovnation/engine/game/ArmyField";
import { bridges } from "@sovnation/engine/game/Bridges";
import { Execution, Game, Player } from "@sovnation/engine/game/Game";
import { iceDecks } from "@sovnation/engine/game/IceDecks";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { SeaIce } from "../src/client/view/SeaIce";
import { executeTicks } from "./util/utils";
import {
  DEEP_WINTER,
  resumed,
  setupSeasons,
  SUMMER,
  turnTo,
} from "./util/Winter";

/**
 * SovNation: over a frozen river or a narrow frozen sea, armies walk, both
 * ways, for as long as the ice holds.
 */
let game: Game;
let me: Player;
let them: Player;

beforeEach(async () => {
  game = await setupSeasons(
    [
      new PlayerInfo("me", PlayerType.Human, "me_client", "me_id"),
      new PlayerInfo("them", PlayerType.Human, "them_client", "them_id"),
    ],
    DEEP_WINTER,
  );
  me = game.player("me_id");
  them = game.player("them_id");
});

/** On the two shores of the gulf of Finland, as this map draws it. */
const FINLAND: [number, number] = [1095, 169];
const ESTONIA: [number, number] = [1110, 182];

/** Gives `p` the land joined to that place, within `radius` tiles. */
function settle(p: Player, [x, y]: [number, number], radius = 18) {
  const start = game.ref(x, y);
  expect(game.isLand(start)).toBe(true);
  const seen = new Set<TileRef>([start]);
  const queue = [start];
  while (queue.length > 0) {
    const t = queue.pop()!;
    p.conquer(t);
    for (const n of game.neighbors(t)) {
      if (seen.has(n) || !game.isLand(n) || game.hasOwner(n)) continue;
      if (game.euclideanDistSquared(start, n) > radius * radius) continue;
      seen.add(n);
      queue.push(n);
    }
  }
}

/** The ways over the ice from `a`'s land to `b`'s. */
function waysBetween(a: Player, b: Player): [TileRef, TileRef][] {
  const out: [TileRef, TileRef][] = [];
  a.borderTiles().forEach((t) => {
    for (const far of game.crossings(t)) {
      if (game.owner(far) === b) out.push([t, far]);
    }
  });
  return out;
}

function attack(troops: number) {
  me.setTroops(troops * 2);
  them.setTroops(1000);
  game.addExecution(
    new AttackExecution(troops, me, them.id(), null, true, null),
  );
}

/** Breaks the ice within a tick, as a bomb does. */
function bang(at: TileRef, radius: number) {
  let left = 1;
  game.addExecution({
    init: () => {},
    tick: () => {
      game.breakIce(at, radius, UnitType.AtomBomb);
      left--;
    },
    isActive: () => left > 0,
    activeDuringSpawnPhase: () => false,
  } as unknown as Execution);
}

/** What people were told while `ticks` went by. */
function heard(ticks: number): string[] {
  const words: string[] = [];
  for (let i = 0; i < ticks; i++) {
    for (const m of game.executeNextTick()[GameUpdateType.DisplayEvent]) {
      words.push(`${m.playerID}:${m.message}`);
    }
  }
  return words;
}

const middle = ([near, far]: [TileRef, TileRef]) =>
  game.ref(
    (game.x(near) + game.x(far)) >> 1,
    (game.y(near) + game.y(far)) >> 1,
  );

describe("the ways over the ice", () => {
  test("join the two shores of a gulf in winter, not in summer", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    expect(waysBetween(me, them).length).toBeGreaterThan(5);
    expect(me.sharesBorderWith(them)).toBe(true);
    expect(them.sharesBorderWith(me)).toBe(true);
    expect(me.nearby()).toContain(them);
    turnTo(game, SUMMER);
    executeTicks(game, 2);
    expect(waysBetween(me, them)).toEqual([]);
    expect(me.sharesBorderWith(them)).toBe(false);
  });

  test("lie on unbroken ice only, never far, never to another continent", () => {
    const ways = game.footWays()!;
    let open = 0;
    for (let way = 0; way < ways.size; way++) {
      if (!ways.open(way)) continue;
      open++;
      const [near, far] = ways.banks(way);
      let wide = 0;
      ways.eachTile(way, (t) => {
        wide++;
        if (!game.isWater(t) || !game.isSolidIce(t)) {
          expect.unreachable(`tile ${t}`);
        }
      });
      if (
        wide < 1 ||
        wide > FOOT_SPAN ||
        !game.isLand(near) ||
        !game.isLand(far) ||
        (shoresOf(game.map(), near) & shoresOf(game.map(), far)) === 0
      ) {
        expect.unreachable(`way ${near}, ${far}`);
      }
      expect(game.crossings(near)).toContain(far);
      expect(game.crossings(far)).toContain(near);
    }
    expect(open).toBeGreaterThan(1000);
  });

  test("are a front as long as they lead to someone else's land", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    const every = () => {
      for (let t = 0; t < game.width() * game.height(); t++) {
        const over = game.crossings(t);
        const apart = over.some((far) => game.ownerID(far) !== game.ownerID(t));
        if (apart !== game.map().frontsAcross(t).length > 0) return t;
      }
      return null;
    };
    const ways = waysBetween(me, them);
    expect(ways.length).toBeGreaterThan(0);
    expect(game.map().frontsAcross(ways[0][0])).toContain(ways[0][1]);
    expect(every()).toBe(null);
    // Taken, then left to no one.
    for (const [, far] of ways) me.conquer(far);
    expect(every()).toBe(null);
    for (const [near] of ways) me.relinquish(near);
    expect(every()).toBe(null);
    bang(middle(ways[0]), 8);
    executeTicks(game, 3);
    expect(every()).toBe(null);
  });

  test("the screen knows them as the engine does", () => {
    const seen = new SeaIce(game.map(), game.config());
    const known = new Map<TileRef, readonly TileRef[]>();
    // Of the screen's own map: here both are one, so what it is told is kept.
    const map = Object.create(game.map(), {
      setFootWays: {
        value: (w: { across(t: TileRef): readonly TileRef[] }) => {
          known.clear();
          for (let t = 0; t < game.width() * game.height(); t++) {
            if (w.across(t).length > 0) known.set(t, w.across(t));
          }
        },
      },
    });
    (seen as unknown as { map: unknown }).map = map;
    const play = (ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        const tick = game.ticks();
        const updates = game.executeNextTick();
        seen.update({ tick, updates } as unknown as GameUpdateViewData, []);
      }
    };
    const same = () => {
      let n = 0;
      for (let t = 0; t < game.width() * game.height(); t++) {
        const here = game.crossings(t);
        const there = known.get(t) ?? [];
        if (here.join() !== there.join()) expect.unreachable(`tile ${t}`);
        n += here.length;
      }
      return n;
    };
    settle(me, FINLAND);
    settle(them, ESTONIA);
    play(2);
    const whole = same();
    bang(middle(waysBetween(me, them)[0]), 20);
    play(2);
    expect(same()).toBeLessThan(whole);
    turnTo(game, SUMMER);
    play(2);
    expect(same()).toBeLessThan(whole / 2);
  });
});

describe("attacks", () => {
  test("go over the ice, and take land beyond it", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    const before = them.numTilesOwned();
    attack(20_000);
    executeTicks(game, 30);
    expect(them.numTilesOwned()).toBeLessThan(before);
    expect(me.outgoingAttacks().length).toBe(1);
  });

  test("turn back at the thaw without losing anyone", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA, 4);
    attack(20_000);
    executeTicks(game, 2);
    turnTo(game, SUMMER);
    // What they already hold beyond the water carries on by itself.
    for (const t of [...me.tiles()]) {
      if (game.y(t) > 175) {
        them.conquer(t);
      }
    }
    executeTicks(game, 1);
    const all = me.troops() + me.outgoingAttacks()[0].troops();
    executeTicks(game, 3);
    executeTicks(game, 20);
    expect(me.outgoingAttacks()).toEqual([]);
    expect(me.troops()).toBeGreaterThanOrEqual(all);
  });

  test("lose half of those crossing when a bomb breaks the ice", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    game.addExecution(new SeasonExecution());
    attack(20_000);
    executeTicks(game, 2);
    const [assault] = me.outgoingAttacks();
    const before = assault.troops();
    const front = assault.borderSize();
    expect(front).toBeGreaterThan(3);
    bang(middle(waysBetween(me, them)[0]), 80);
    const words = heard(2);
    expect(waysBetween(me, them)).toEqual([]);
    expect(assault.troops()).toBeLessThan(before * 0.75);
    expect(words).toContain("1:events_display.ice_gave_way");
    // Those who defend lose nobody to it.
    expect(words).not.toContain("2:events_display.ice_gave_way");
  });

  /** What the screens are told of the attacks on the ice, tick by tick. */
  const crossings = (ticks: number) => {
    const all: IceCrossingUpdate[] = [];
    for (let i = 0; i < ticks; i++) {
      all.push(...game.executeNextTick()[GameUpdateType.IceCrossing]);
    }
    return all;
  };

  test("are shown from bank to bank for as long as they cross", async () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    expect(crossings(3)).toEqual([]);
    attack(20_000);
    const seen = crossings(45);
    const [first] = seen;
    expect(first.open).toBe(true);
    expect(first.owner).toBe(me.smallID());
    expect(first.attack).toBe(me.outgoingAttacks()[0].id());
    expect(game.owner(first.from)).toBe(me);
    expect(game.crossings(first.from)).toContain(first.to);
    // Then its troops, every two seconds, and nothing else.
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.length).toBeLessThan(5);
    expect(seen[seen.length - 1].troops).toBeLessThan(first.troops);
    expect(seen.every((u) => u.open && u.from === first.from)).toBe(true);
    // A game resumed goes on with it.
    game = await resumed(game);
    me = game.player("me_id");
    me.outgoingAttacks()[0].orderRetreat();
    me.outgoingAttacks()[0].executeRetreat();
    expect(crossings(3)).toMatchObject([
      { open: false, broke: false, from: first.from, to: first.to },
    ]);
  });

  test("are shown falling into the water when the ice breaks", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    attack(20_000);
    const [first] = crossings(20);
    bang(middle([first.from, first.to]), 80);
    expect(crossings(3)).toMatchObject([
      { open: false, broke: true, attack: first.attack },
    ]);
  });
});

describe("one's own army", () => {
  /** A way so wide that the army stands on the ice between its banks. */
  function gulfOfMine(): { deck: number; cell: number } {
    const field = armyField(game)!;
    const ways = game.footWays()!;
    for (let way = 0; way < ways.size; way++) {
      if (!ways.open(way)) continue;
      const [near, far] = ways.banks(way);
      // South of the seas that never thaw.
      if (game.y(near) < 120) continue;
      const cells: number[] = [];
      ways.eachTile(way, (t) => cells.push(field.cellOf(t)));
      const cell = cells.find(
        (c) =>
          field.cheb(c, field.cellOf(near)) > 0 &&
          field.cheb(c, field.cellOf(far)) > 0,
      );
      if (cell === undefined) continue;
      me.conquer(near);
      me.conquer(far);
      return { deck: way, cell };
    }
    throw new Error("no way that wide");
  }

  beforeEach(() => {
    game.addExecution(new ArmyFieldExecution(), new SeasonExecution());
  });

  test("stands on the ice between its two shores, and drowns with it", () => {
    executeTicks(game, 2);
    const field = armyField(game)!;
    const { deck, cell } = gulfOfMine();
    settle(me, FINLAND, 6);
    me.setTroops(50_000);
    executeTicks(game, 12);
    const f = field.field(me);
    expect(f.land.has(cell)).toBe(true);
    expect([...iceDecks(game).held()].length).toBeGreaterThan(0);
    field.setRest(f, cell, 10_000);
    me.setTroops(Math.ceil(field.field(me).total()));
    const before = me.troops();
    const [near, far] = game.footWays()!.banks(deck);
    bang(middle([near, far]), 6);
    executeTicks(game, 2);
    expect(f.land.has(cell)).toBe(false);
    expect(f.rest.has(cell)).toBe(false);
    expect(before - me.troops()).toBeGreaterThan(9_900);
  });

  test.each(["its own ice", "ice elsewhere"])(
    "after a crater the ways have other numbers: %s breaks",
    (which) => {
      vi.spyOn(game.config(), "waterNukes").mockReturnValue(true);
      executeTicks(game, 2);
      const field = armyField(game)!;
      const { deck, cell } = gulfOfMine();
      const ways = game.footWays()!;
      const mine = ways.banks(deck);
      settle(me, FINLAND, 6);
      executeTicks(game, 12);
      // Land blown into the sea far away, at the bank of a way before it.
      const at = Array.from({ length: deck }, (_, i) => ways.banks(i)[0]).find(
        (t) => game.manhattanDist(t, mine[0]) > 200 && game.y(t) > 60,
      )!;
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const t = game.ref(game.x(at) + dx, game.y(at) + dy);
          if (game.isLand(t)) game.queueWaterConversion(t);
        }
      }
      while (game.footWays() === ways) game.executeNextTick();
      const now = game.footWays()!;
      expect(now.banks(deck)).not.toEqual(mine);
      const f = field.field(me);
      field.setRest(f, cell, 10_000);
      me.setTroops(Math.ceil(f.total()));
      const before = me.troops();
      const broken = which === "its own ice" ? mine : now.banks(deck);
      game.breakIce(middle([...broken]), 2, UnitType.AircraftCarrier);
      if (which === "its own ice") {
        expect(before - me.troops()).toBeGreaterThan(9_900);
        expect(f.land.has(cell)).toBe(false);
      } else {
        expect(me.troops()).toBe(before);
        expect(f.rest.get(cell)).toBe(10_000);
        expect(f.land.has(cell)).toBe(true);
      }
      // What is left of it holds.
      const left = me.troops();
      executeTicks(game, 12);
      expect(me.troops()).toBeGreaterThanOrEqual(left);
    },
  );

  test("falls back to the shore at the thaw", () => {
    executeTicks(game, 2);
    const field = armyField(game)!;
    const { cell } = gulfOfMine();
    settle(me, FINLAND, 6);
    me.setTroops(50_000);
    executeTicks(game, 12);
    const f = field.field(me);
    field.setRest(f, cell, 10_000);
    me.setTroops(Math.ceil(field.field(me).total()));
    const before = me.troops();
    turnTo(game, SUMMER);
    executeTicks(game, 25);
    expect(f.land.has(cell)).toBe(false);
    expect(f.rest.has(cell)).toBe(false);
    expect(before - me.troops()).toBeLessThan(2_500);
  });

  test("a saved game goes on the same", async () => {
    executeTicks(game, 2);
    gulfOfMine();
    settle(me, FINLAND);
    settle(them, ESTONIA);
    attack(20_000);
    executeTicks(game, 23);
    const again = await resumed(game);
    const hash = (g: Game) => (g as unknown as { hash(): number }).hash();
    expect(hash(again)).toBe(hash(game));
    for (let i = 0; i < 60; i++) {
      game.executeNextTick();
      again.executeNextTick();
    }
    expect(hash(again)).toBe(hash(game));
    expect([...iceDecks(again).held()]).toEqual([...iceDecks(game).held()]);
  });
});

describe("what people are told", () => {
  test("whom the ice joins to them, and 30 s before it melts", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    game.addExecution(new SeasonExecution());
    const said = vi.spyOn(game, "displayMessage");
    expect(heard(60)).toEqual([
      "1:events_display.ice_front",
      "2:events_display.ice_front",
    ]);
    // A click shows one's own bank of the crossing.
    expect(said.mock.calls.map((c) => game.owner(c[7]!))).toEqual([me, them]);
    said.mockRestore();
    expect(heard(120)).toEqual([]);
    // To the end of the winter.
    let words: string[] = [];
    let left = 0;
    for (let i = 0; i < 100 && waysBetween(me, them).length > 0; i++) {
      const said = heard(50);
      if (words.length === 0 && said.length > 0) left = 0;
      words = [...words, ...said];
      left += 50;
    }
    expect(waysBetween(me, them)).toEqual([]);
    expect(words).toEqual([
      "1:events_display.ice_front_ends",
      "2:events_display.ice_front_ends",
    ]);
    expect(left).toBeGreaterThanOrEqual(200);
    expect(left).toBeLessThanOrEqual(350);
  });

  test("nothing of the ice when a bridge joins them already", () => {
    settle(me, FINLAND);
    settle(them, ESTONIA);
    game.addExecution(new SeasonExecution());
    const [[near, far]] = waysBetween(me, them);
    bridges(game).set(1, {
      near,
      far,
      lanes: [],
      cells: [],
      holder: 0,
      since: 0,
    });
    expect(heard(60)).toEqual([]);
  });
});
