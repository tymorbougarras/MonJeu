import { Difficulty, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  DisplayMessageUpdate,
  GameUpdateType,
  InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceAim,
  InfluenceKind,
  PlayerInfluence,
} from "@sovnation/engine-api/game/Influences";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { InfluenceExecution } from "@sovnation/engine/execution/InfluenceExecution";
import { PlayerExecution } from "@sovnation/engine/execution/PlayerExecution";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { aimInfluence } from "@sovnation/engine/game/influence/Influence";
import { snapshotGame } from "@sovnation/engine/snapshot/GameSnapshot";
import { playerInfo, setup } from "../util/Setup";
import { diffSnapshots, roundTrip } from "../util/Snapshot";

/** Stripes of the plains, one country each, and what happens to them. */
export interface World {
  game: Game;
  players: Player[];
  news: InfluenceUpdate[];
  lines: DisplayMessageUpdate[];
  run(ticks: number): void;
  order(
    author: Player,
    kind: InfluenceKind,
    more?: { on?: Player; tile?: number; gold?: number; atMost?: number },
  ): void;
  aim(
    author: Player,
    kind: InfluenceKind,
    more?: { on?: Player; tile?: number; gold?: number },
  ): InfluenceAim;
}

export async function world(
  countries: [string, PlayerType, number][],
  options: {
    map?: string;
    difficulty?: Difficulty;
    troops?: number;
    gold?: number;
    /** With the living army, and every country growing and earning. */
    alive?: boolean;
  } = {},
): Promise<World> {
  const map = options.map ?? "big_plains";
  const difficulty = options.difficulty ?? Difficulty.Medium;
  const game = await setup(
    map,
    { difficulty, instantBuild: true },
    countries.map(([id, type]) => playerInfo(id, type)),
  );
  if (options.alive) {
    game.addExecution(new ArmyFieldExecution());
    game.executeNextTick();
  }
  const players = countries.map(([id]) => game.player(id));
  let left = 0;
  countries.forEach(([, , width], i) => {
    for (let x = left; x < left + width; x++) {
      for (let y = 0; y < game.height(); y++) {
        const tile = game.ref(x, y);
        if (game.isLand(tile) && !game.isImpassable(tile)) {
          players[i].conquer(tile);
        }
      }
    }
    left += width;
    players[i].addTroops(options.troops ?? 200_000);
    players[i].setGold(BigInt(options.gold ?? 20_000_000));
    if (options.alive) game.addExecution(new PlayerExecution(players[i]));
  });
  const news: InfluenceUpdate[] = [];
  const lines: DisplayMessageUpdate[] = [];
  const asOrder = (
    kind: InfluenceKind,
    more: { on?: Player; tile?: number; gold?: number } = {},
  ) => ({
    kind,
    target: more.on?.id() ?? null,
    tile: more.tile ?? null,
    gold: more.gold ?? 0,
  });
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      const updates = game.executeNextTick();
      news.push(...(updates[GameUpdateType.Influence] as InfluenceUpdate[]));
      lines.push(
        ...(updates[GameUpdateType.DisplayEvent] as DisplayMessageUpdate[]),
      );
    }
  };
  return {
    game,
    players,
    news,
    lines,
    run,
    order(author, kind, more) {
      const order = asOrder(kind, more);
      game.addExecution(
        new InfluenceExecution(author, order, false, more?.atMost ?? null),
      );
      run(1);
    },
    aim: (author, kind, more) =>
      aimInfluence(game, author, asOrder(kind, more)),
  };
}

/** What every screen is told of `player`; a person, about themselves too. */
export function shownOf(w: World, player: Player): PlayerInfluence | null {
  const person = player.type() === PlayerType.Human;
  return w.game.influences().shown(player.smallID(), person);
}

/** Lines of the feed a player was shown, without their prefix. */
export function linesOf(w: World, player: Player): string[] {
  return w.lines
    .filter((l) => l.playerID === player.smallID())
    .map((l) => l.message.replace("events_display.", ""));
}

/**
 * A save made now and loaded again goes on exactly as this game, `ticks`
 * long. As the army field's own tests do it: what the field works out again
 * after a load isn't in the save, so only the saves are compared.
 */
export async function expectSameAfterSave(w: World, ticks: number) {
  const { bytes, restored, again } = await roundTrip(w.game, "big_plains");
  expect(diffSnapshots(bytes, again)).toEqual([]);
  for (let i = 1; i <= ticks; i++) {
    w.game.executeNextTick();
    restored.executeNextTick();
    if (i % 25 !== 0 && i !== ticks) continue;
    const diffs = diffSnapshots(snapshotGame(w.game), snapshotGame(restored));
    if (diffs.length > 0) {
      throw new Error(`not the same after ${i} ticks:\n${diffs.join("\n")}`);
    }
  }
}
