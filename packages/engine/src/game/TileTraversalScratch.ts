import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { GameMapImpl } from "@sovnation/engine-lib/game/GameMapImpl";
import { WalkMarks } from "@sovnation/engine-lib/game/WalkMarks";
import { Game } from "./Game";

/**
 * Shared per-game traversal scratch: the map's own marks (one slot per tile)
 * plus a reusable stack, so BFS/DFS passes over the map allocate nothing per
 * query. A single scratch is shared by all traversal users of a game — the
 * marks are 17 MB on the big map, so each user keeping its own would multiply
 * that cost.
 *
 * Usage contract: call bumpTraversalGeneration() at the start of a traversal
 * pass and treat visited[t] === gen as "seen this pass". A pass must run to
 * completion synchronously — starting another pass (by any user, bfs() of the
 * map included) invalidates the previous generation's marks. The simulation
 * is single-threaded and no current traversal triggers another mid-pass.
 */
export interface TileTraversalScratch {
  marks: WalkMarks;
  /** The marks themselves. */
  visited: Uint16Array;
  stack: TileRef[];
}

const scratches = new WeakMap<Game, TileTraversalScratch>();

export function tileTraversalScratch(game: Game): TileTraversalScratch {
  let scratch = scratches.get(game);
  if (!scratch) {
    const map = game.map();
    const marks =
      map instanceof GameMapImpl
        ? map.walkMarks()
        : new WalkMarks(map.width() * map.height());
    scratch = { marks, visited: marks.seen, stack: [] };
    scratches.set(game, scratch);
  }
  return scratch;
}

/** Starts a new traversal pass and returns its generation stamp. */
export function bumpTraversalGeneration(scratch: TileTraversalScratch): number {
  return scratch.marks.next();
}
