import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  Difficulty,
  PlayerInfo,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { PseudoRandom } from "@sovnation/engine-lib/PseudoRandom";
import { NationAttackBehavior } from "@sovnation/engine/execution/nation/NationAttackBehavior";
import { NationEmojiBehavior } from "@sovnation/engine/execution/nation/NationEmojiBehavior";
import {
  drownsEveryYear,
  groundSlowness,
  isBadCrossing,
  isFrontOpen,
  openTheIce,
  portWorth,
} from "@sovnation/engine/execution/nation/NationSeasons";
import { NationStance } from "@sovnation/engine/execution/nation/NationStance";
import { NationWarshipBehavior } from "@sovnation/engine/execution/nation/NationWarshipBehavior";
import { WarshipExecution } from "@sovnation/engine/execution/WarshipExecution";
import { WorldEventsExecution } from "@sovnation/engine/execution/WorldEventsExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { describe, expect, test } from "vitest";
import { executeTicks } from "./util/utils";
import {
  AUTUMN,
  DEEP_WINTER,
  MONSOON,
  setupSeasons,
  SUMMER,
  tileNear,
  turnTo,
} from "./util/Winter";

/** What the nations make of the seasons, on the real Earth in half size. */
const LEVELS = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];
const GANGES: [number, number] = [82, 25.5];
const BOTHNIA: [number, number] = [20, 62];

async function play(difficulty: Difficulty, minute: number) {
  const game = await setupSeasons(
    [
      new PlayerInfo("me", PlayerType.Nation, null, "me_id"),
      new PlayerInfo("them", PlayerType.Nation, null, "them_id"),
    ],
    minute,
    difficulty,
  );
  return { game, me: game.player("me_id"), them: game.player("them_id") };
}

/** The minutes of a game in steps of 25 s, from one to another. */
function* minutes(from: number, to: number) {
  for (let m = from; m < to; m += 250 / 600) yield m;
}

const shoreAt = (game: Game, [lon, lat]: [number, number]) =>
  tileNear(game, lon, lat, (t) => game.isShore(t) && game.isLand(t));

function mind(game: Game, player: Player): NationAttackBehavior {
  const random = () => new PseudoRandom(42);
  const emoji = new NationEmojiBehavior(random(), game, player);
  return new NationAttackBehavior(
    random(),
    game,
    player,
    0,
    0,
    0,
    new NationStance(random(), game, player),
    emoji,
    new NationWarshipBehavior(random(), game, player, emoji),
  );
}

describe("a nation at war", () => {
  test.each(LEVELS)("%s: nobody marches into a flood", async (level) => {
    const { game, me, them } = await play(level, MONSOON);
    turnTo(game, MONSOON);
    executeTicks(game, 3);
    // They hold the drowned banks, we the dry land around.
    const centre = tileNear(game, ...GANGES, (t) => game.isWater(t));
    for (let dy = -9; dy <= 9; dy++) {
      for (let dx = -9; dx <= 9; dx++) {
        const t = game.ref(game.x(centre) + dx, game.y(centre) + dy);
        if (!game.isLand(t)) continue;
        (game.closedGround(t) !== null ? them : me).conquer(t);
      }
    }
    me.setTroops(200_000);
    them.setTroops(1_000);
    executeTicks(game, 1);
    expect(me.sharesBorderWith(them)).toBe(true);
    expect(mind(game, me).strike(them)).toBe(false);
    // The water is gone: now they may.
    turnTo(game, 14.5);
    executeTicks(game, 3);
    expect(mind(game, me).strike(them)).toBe(true);
  });

  test.each(["free", "ruined"])(
    "leaves %s land alone while it is under water",
    async (kind) => {
      const { game, me } = await play(Difficulty.Hard, MONSOON);
      turnTo(game, MONSOON);
      executeTicks(game, 3);
      const centre = tileNear(game, ...GANGES, (t) => game.isWater(t));
      const drowned: TileRef[] = [];
      for (let dy = -9; dy <= 9; dy++) {
        for (let dx = -9; dx <= 9; dx++) {
          const t = game.ref(game.x(centre) + dx, game.y(centre) + dy);
          if (!game.isLand(t)) continue;
          if (game.closedGround(t) === null) me.conquer(t);
          else drowned.push(t);
        }
      }
      // Nothing else is free around.
      const other = game.player("them_id");
      me.borderTiles().forEach((t) =>
        game.forEachNeighbor(t, (n) => {
          if (!game.isLand(n) || game.hasOwner(n)) return;
          if (game.closedGround(n) === null) other.conquer(n);
          else if (!drowned.includes(n)) drowned.push(n);
        }),
      );
      if (kind === "ruined") for (const t of drowned) game.setFallout(t, true);
      const nation = mind(game, me) as unknown as {
        scanBorders(): { freeLand: boolean };
        isBorderingNukedTerritory(): boolean;
      };
      const wanted = () =>
        kind === "free"
          ? nation.scanBorders().freeLand
          : nation.isBorderingNukedTerritory();
      expect(drowned.length).toBeGreaterThan(5);
      expect(wanted()).toBe(false);
      turnTo(game, 14.5);
      executeTicks(game, 3);
      expect(wanted()).toBe(true);
    },
  );

  test("the harder the game, the sooner it gives up a front on ice about to break", async () => {
    const left: number[] = [];
    for (const level of LEVELS) {
      const { game } = await play(level, DEEP_WINTER);
      const ways = game.footWays()!;
      const frozen: [TileRef, TileRef][] = [];
      for (let i = 0; i < ways.size; i++) {
        if (ways.open(i)) frozen.push([...ways.banks(i)] as [number, number]);
      }
      expect(frozen.length).toBeGreaterThan(100);
      const shut = (minute: number) => {
        turnTo(game, minute);
        game.executeNextTick();
        return frozen.filter(
          ([a, b]) =>
            game.crossings(a).includes(b) &&
            !(isFrontOpen(game, a, b) && isFrontOpen(game, b, a)),
        ).length;
      };
      let given = 0;
      for (const m of minutes(14.5, 19)) given += shut(m);
      left.push(given);
    }
    expect(left[0]).toBe(0);
    expect(left[1]).toBeGreaterThan(0);
    expect(left[2]).toBeGreaterThan(left[1]);
    expect(left[3]).toBeGreaterThan(left[2]);
  }, 60_000);

  test("Hard and Impossible mind the mud and the snow, the others do not", async () => {
    for (const level of LEVELS) {
      const { game } = await play(level, DEEP_WINTER);
      const moscow = tileNear(game, 37.6, 55.7, (t) => game.isLand(t));
      const lagos = tileNear(game, 4, 7.5, (t) => game.isLand(t));
      const minds =
        level === Difficulty.Hard || level === Difficulty.Impossible;
      expect(groundSlowness(game, moscow) > 1).toBe(minds);
      expect(groundSlowness(game, lagos)).toBe(1);
      expect(groundSlowness(game, null)).toBe(1);
    }
  });
});

describe("its boats", () => {
  test("do not leave for a sea about to freeze, but on Easy", async () => {
    for (const level of LEVELS) {
      const { game } = await play(level, AUTUMN);
      const water = tileNear(game, 21.5, 63.5, (t) => game.isWater(t));
      const route = [water, shoreAt(game, [21.5, 63.5])];
      let warned = 0;
      for (const m of minutes(7, 13)) {
        turnTo(game, m);
        game.executeNextTick();
        // Before the ice is there.
        if (!game.isClosedWater(water) && isBadCrossing(game, route)) warned++;
      }
      expect(warned > 0).toBe(level !== Difficulty.Easy);
    }
  });

  test("wait for a storm to pass, on Hard and Impossible", async () => {
    for (const level of LEVELS) {
      const { game } = await play(level, SUMMER);
      const events = new WorldEventsExecution(7);
      game.addExecution(events);
      executeTicks(game, 2);
      const sea = tileNear(game, -30, 45, (t) => game.isWater(t));
      expect(isBadCrossing(game, [sea])).toBe(false);
      expect(events.force(WorldEventKind.SeaStorm, game.ticks(), sea)).toBe(
        null,
      );
      executeTicks(game, 60);
      expect(isBadCrossing(game, [sea])).toBe(
        level === Difficulty.Hard || level === Difficulty.Impossible,
      );
    }
  });
});

describe("what it builds", () => {
  test("ports keep off the ice and farms off the floods, but on Easy", async () => {
    for (const level of LEVELS) {
      const { game } = await play(level, SUMMER);
      const looks = level !== Difficulty.Easy;
      const bank = tileNear(
        game,
        ...GANGES,
        (t) => game.isLand(t) && game.neighbors(t).some((n) => game.isWater(n)),
      );
      expect(portWorth(game, shoreAt(game, BOTHNIA)) < 1).toBe(looks);
      expect(portWorth(game, shoreAt(game, [-1.5, 46]))).toBe(1);
      expect(drownsEveryYear(game, bank)).toBe(looks);
      expect(
        drownsEveryYear(
          game,
          tileNear(game, 2, 47, (t) => game.isLand(t)),
        ),
      ).toBe(false);
    }
  });
});

describe("the ice before a coast it wants", () => {
  test.each(LEVELS)(
    "%s: a warship opens it",
    async (level) => {
      const { game, me, them } = await play(level, DEEP_WINTER);
      // Us in the south of Sweden, them at the bottom of the gulf.
      const home = shoreAt(game, [16.5, 57]);
      const north = shoreAt(game, [21.5, 63.3]);
      for (const [who, at] of [
        [me, home],
        [them, north],
      ] as const) {
        for (let dy = -3; dy <= 3; dy++) {
          for (let dx = -3; dx <= 3; dx++) {
            const t = game.ref(game.x(at) + dx, game.y(at) + dy);
            if (game.isLand(t)) who.conquer(t);
          }
        }
      }
      const sea = tileNear(
        game,
        18,
        56.5,
        (t) => game.isOcean(t) && !game.isClosedWater(t),
      );
      const ship = me.buildUnit(UnitType.Warship, sea, { patrolTile: sea });
      game.addExecution(new WarshipExecution(ship));
      executeTicks(game, 2);
      const random = new PseudoRandom(3);
      let tries = 0;
      while (!openTheIce(game, me, them, random)) {
        expect(++tries).toBeLessThan(60);
      }
      expect(tries === 0 || level !== Difficulty.Impossible).toBe(true);
      executeTicks(game, 2);
      const goal = ship.warshipState().patrolTile!;
      expect(game.isSolidIce(goal)).toBe(true);
      // One is on its way: no other goes.
      for (let i = 0; i < 30; i++) {
        expect(openTheIce(game, me, them, random)).toBe(false);
      }
      const before = game.isBrokenIce(goal);
      expect(before).toBe(false);
      let left = 4000;
      while (!game.isBrokenIce(goal) && left > 0) {
        executeTicks(game, 50);
        left -= 50;
      }
      expect(game.isBrokenIce(goal)).toBe(true);
    },
    60_000,
  );

  test("waits when its own shore is in the ice, or its fleet lands troops", async () => {
    const { game, me, them } = await play(Difficulty.Impossible, DEEP_WINTER);
    const sea = tileNear(
      game,
      18,
      56.5,
      (t) => game.isOcean(t) && !game.isClosedWater(t),
    );
    const ship = me.buildUnit(UnitType.Warship, sea, { patrolTile: sea });
    game.addExecution(new WarshipExecution(ship));
    executeTicks(game, 2);
    them.conquer(shoreAt(game, [21.5, 63.3]));
    // The north of Sweden, where no boat leaves in winter.
    me.conquer(shoreAt(game, [22.5, 65.3]));
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(false);
    me.conquer(shoreAt(game, [16.5, 57]));
    me.setLanding({} as never);
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(false);
    me.setLanding(null);
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(true);
  });

  test("opens for the ship that gets there first, never for one a world away", async () => {
    const { game, me, them } = await play(Difficulty.Impossible, DEEP_WINTER);
    me.conquer(shoreAt(game, [16.5, 57]));
    them.conquer(shoreAt(game, [21.5, 63.3]));
    const warship = (lon: number, lat: number) => {
      const sea = tileNear(
        game,
        lon,
        lat,
        (t) => game.isOcean(t) && !game.isClosedWater(t),
      );
      return me.buildUnit(UnitType.Warship, sea, { patrolTile: sea });
    };
    const pacific = warship(150, 20);
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(false);
    const station = pacific.warshipState().patrolTile;
    const biscay = warship(-5, 46);
    const baltic = warship(18, 56.5);
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(true);
    executeTicks(game, 2);
    expect(pacific.warshipState().patrolTile).toBe(station);
    expect(biscay.warshipState().patrolTile).toBe(biscay.tile());
    expect(game.isSolidIce(baltic.warshipState().patrolTile!)).toBe(true);
  });

  test("is not left half open for another coast", async () => {
    const { game, me, them } = await play(Difficulty.Impossible, DEEP_WINTER);
    me.conquer(shoreAt(game, [16.5, 57]));
    them.conquer(shoreAt(game, [21.5, 63.3]));
    const sea = tileNear(
      game,
      18,
      56.5,
      (t) => game.isOcean(t) && !game.isClosedWater(t),
    );
    const ship = me.buildUnit(UnitType.Warship, sea, { patrolTile: sea });
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(true);
    executeTicks(game, 2);
    const goal = ship.warshipState().patrolTile!;
    // Then it would rather have the other end of the gulf of Finland.
    const other = game.addPlayer(
      new PlayerInfo("other", PlayerType.Nation, null, "other_id"),
    );
    other.conquer(shoreAt(game, [27.5, 60.4]));
    expect(openTheIce(game, me, other, new PseudoRandom(3))).toBe(false);
    executeTicks(game, 2);
    expect(ship.warshipState().patrolTile).toBe(goal);
  });

  test("stays shut in a game without seasons, or with no ship", async () => {
    const { game, me, them } = await play(Difficulty.Impossible, DEEP_WINTER);
    them.conquer(shoreAt(game, [21.5, 63.3]));
    me.conquer(shoreAt(game, [16.5, 57]));
    expect(openTheIce(game, me, them, new PseudoRandom(3))).toBe(false);
  });
});
