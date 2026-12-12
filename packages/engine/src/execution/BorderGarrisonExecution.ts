import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  zFinite,
  zPlayerRef,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import { ArmyExecution } from "./ArmyExecution";

/** The most armies one "hold the borders" order splits into. */
export const GARRISON_MAX_POSTS = 12;
/** Border tiles per post: a short border gets fewer, larger posts. */
const GARRISON_TILES_PER_POST = 20;
/** The smallest army a post gets; below it, fewer posts. */
const GARRISON_MIN_TROOPS = 500;

/**
 * SovNation "hold the borders": spreads `troops` of the unassigned pool
 * along the country's borders as stationed armies, so the borders hold
 * better. Borders with other players come first; a country that has none
 * guards its edge with the wilderness. The posts are spread out by
 * farthest-point sampling (deterministic), each an army that musters at the
 * nearest city or farm and marches there.
 */
export class BorderGarrisonExecution implements Execution {
  constructor(
    private owner: Player,
    private troops: number,
  ) {}

  init(mg: Game, _ticks: number): void {
    if (!this.owner.isAlive() || !(this.troops >= 1)) return;
    const troops = Math.min(this.troops, this.owner.troops());
    const posts = borderPosts(mg, this.owner, troops);
    if (posts.length === 0) return;
    const each = Math.floor(troops / posts.length);
    for (const tile of posts) {
      mg.addExecution(new ArmyExecution(this.owner, tile, each));
    }
  }

  tick(_ticks: number): void {}

  isActive(): boolean {
    return false;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(w: SnapshotWriter): ExecRecord {
    return BorderGarrisonSnapshot.write({
      owner: w.player(this.owner),
      troops: this.troops,
    });
  }

  restoreSnapshot(s: BorderGarrisonState, r: SnapshotReader): void {
    this.owner = r.player(s.owner);
    this.troops = s.troops;
  }
}

/**
 * Where the posts of a "hold the borders" order go: own border tiles, those
 * facing another player first, spread out as far from each other as they
 * can be.
 */
export function borderPosts(
  mg: Game,
  owner: Player,
  troops: number,
): TileRef[] {
  const facingPlayers: TileRef[] = [];
  const facingWild: TileRef[] = [];
  owner.borderTiles().forEach((t) => {
    if (!mg.isLand(t)) return;
    let player = false;
    let wild = false;
    for (const n of mg.neighbors(t)) {
      if (!mg.isLand(n)) continue;
      const o = mg.owner(n);
      if (o === owner) continue;
      if (o.isPlayer()) {
        if (!owner.isFriendly(o as Player)) player = true;
      } else {
        wild = true;
      }
    }
    if (player) facingPlayers.push(t);
    else if (wild) facingWild.push(t);
  });
  const pool = facingPlayers.length > 0 ? facingPlayers : facingWild;
  if (pool.length === 0) return [];
  pool.sort((a, b) => a - b);
  const count = Math.max(
    1,
    Math.min(
      GARRISON_MAX_POSTS,
      Math.ceil(pool.length / GARRISON_TILES_PER_POST),
      Math.floor(troops / GARRISON_MIN_TROOPS),
    ),
  );
  // Farthest-point sampling from the lowest tile: each next post is the
  // border tile farthest from every post so far.
  const posts: TileRef[] = [pool[0]];
  const nearest = pool.map((t) => mg.euclideanDistSquared(t, pool[0]));
  while (posts.length < count) {
    let bi = -1;
    let bd = -1;
    for (let i = 0; i < pool.length; i++) {
      if (nearest[i] > bd) {
        bd = nearest[i];
        bi = i;
      }
    }
    if (bi < 0 || bd === 0) break;
    const p = pool[bi];
    posts.push(p);
    for (let i = 0; i < pool.length; i++) {
      const d = mg.euclideanDistSquared(pool[i], p);
      if (d < nearest[i]) nearest[i] = d;
    }
  }
  return posts;
}

const BorderGarrisonStateSchema = z.object({
  owner: zPlayerRef(),
  troops: zFinite(),
});
type BorderGarrisonState = z.infer<typeof BorderGarrisonStateSchema>;

export const BorderGarrisonSnapshot = execSnapshotType({
  name: "BorderGarrison",
  version: 1,
  schema: BorderGarrisonStateSchema,
  cls: () => BorderGarrisonExecution,
});
