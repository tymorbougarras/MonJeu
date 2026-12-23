import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { TerraNullius } from "@sovnation/engine-api/game/GameTypes";
import {
  snapshotType,
  zFinite,
  zInt,
  zPlayerRef,
  zTile,
  zTiles,
} from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import type {
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";
import type { Column } from "./ArmyColumns";
import { armyField } from "./ArmyField";
import { Attack, Player } from "./Game";
import { GameImpl } from "./GameImpl";
import { PlayerImpl } from "./PlayerImpl";

export class AttackImpl implements Attack {
  private _isActive = true;
  private _borderSize = 0;
  public _retreating = false;
  public _retreated = false;
  /** Not stored: its soldiers, once found (see column()). */
  private _column: Column | null = null;

  constructor(
    private _id: string,
    private _target: Player | TerraNullius,
    private _attacker: Player,
    private _troops: number,
    private _sourceTile: TileRef | null,
    private _border: Set<number>,
    private _mg: GameImpl,
    private _frontTile: TileRef | null = null,
  ) {}

  sourceTile(): TileRef | null {
    return this._sourceTile;
  }

  frontTile(): TileRef | null {
    return this._frontTile;
  }

  target(): Player | TerraNullius {
    return this._target;
  }
  attacker(): Player {
    return this._attacker;
  }
  /** Its soldiers in the field: it has no others. */
  column(): Column | null {
    this._column ??=
      armyField(this._mg)?.columns.of(this._attacker.smallID(), this._id) ??
      null;
    return this._column;
  }
  troops(): number {
    return this.column()?.total() ?? this._troops;
  }
  atFront(): number {
    return this.column()?.atFront() ?? this._troops;
  }
  setTroops(troops: number) {
    this._troops = Math.max(0, troops);
    const column = this.column();
    const now = column?.total() ?? 0;
    if (column !== null && now > 0) column.scale(this._troops / now);
  }

  /** That share (0..1) of its soldiers dies, wherever they are. */
  lose(share: number) {
    const dead = this.troops() * share;
    const column = this.column();
    this.setTroops(this.troops() - dead);
    if (column !== null) column.dead += dead;
  }

  isActive() {
    return this._isActive;
  }

  id() {
    return this._id;
  }

  delete() {
    if (this._target.isPlayer()) {
      (this._target as PlayerImpl)._incomingAttacks = (
        this._target as PlayerImpl
      )._incomingAttacks.filter((a) => a !== this);
    }

    (this._attacker as PlayerImpl)._outgoingAttacks = (
      this._attacker as PlayerImpl
    )._outgoingAttacks.filter((a) => a !== this);

    this._isActive = false;
    // Those it still had are gone with it (AttackExecution puts them back in
    // the guard first when it ends by itself).
    const column = this.column();
    if (column !== null) {
      this._troops = 0;
      armyField(this._mg)!.columns.drop(column);
      this._column = null;
    }
  }

  orderRetreat() {
    this._retreating = true;
  }

  executeRetreat() {
    this._retreated = true;
  }

  retreating(): boolean {
    return this._retreating;
  }

  retreated(): boolean {
    return this._retreated;
  }

  borderSize(): number {
    return this._borderSize;
  }

  borderTiles(): ReadonlySet<TileRef> {
    return this._border;
  }

  clearBorder(): void {
    this._borderSize = 0;
    this._border.clear();
  }

  addBorderTile(tile: TileRef): void {
    if (!this._border.has(tile)) {
      this._borderSize += 1;
      this._border.add(tile);
    }
  }

  removeBorderTile(tile: TileRef): void {
    if (this._border.has(tile)) {
      this._borderSize -= 1;
      this._border.delete(tile);
    }
  }

  // Returns the top 2 clustered positions of the attack's border.
  // If the second cluster is too small, only returns the largest one.
  clusteredPositions(): TileRef[] {
    if (this._borderSize === 0) {
      const tile = this.sourceTile();
      return tile !== null ? [tile] : [];
    }
    return this.clusterBorderTiles(30, 2);
  }

  // Partitions the attack's border tiles into disconnected segments using BFS,
  // then returns one representative tile per segment.
  //
  // Border tiles naturally fragment when fighting across non-contiguous
  // territory (e.g. islands, chokepoints).
  //
  // Results are sorted largest-first, small clusters below minSize are
  // dropped (the largest is always kept as a fallback), and the list is capped
  // at maxClusters to avoid label clutter on heavily fragmented borders.
  private clusterBorderTiles(minSize: number, maxClusters: number): TileRef[] {
    const map = this._mg.map();
    const visited = new Set<TileRef>();
    const clusters: { tile: TileRef; size: number }[] = [];

    for (const startTile of this._border) {
      if (visited.has(startTile)) continue;

      const queue: TileRef[] = [startTile];
      visited.add(startTile);
      let qi = 0;
      let sumX = 0;
      let sumY = 0;
      let count = 0;

      while (qi < queue.length) {
        const t = queue[qi++];
        sumX += map.x(t);
        sumY += map.y(t);
        count++;

        this._mg.forEachNeighborWithDiag(t, (neighbor) => {
          if (this._border.has(neighbor) && !visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        });
      }

      // The centroid (sumX/count, sumY/count) may not be a real border tile,
      // so we pick whichever tile in the cluster is closest to it. This ensures
      // the representative always sits on an actual front-line tile.
      const cx = sumX / count;
      const cy = sumY / count;
      let best = queue[0];
      let bestDist = Infinity;
      for (const t of queue) {
        const dx = map.x(t) - cx;
        const dy = map.y(t) - cy;
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          best = t;
        }
      }
      clusters.push({ tile: best, size: count });
    }

    clusters.sort((a, b) => b.size - a.size);

    switch (clusters.length) {
      case 0:
        return [];
      case 1:
        // If there's only one cluster, return it even if it's smaller than minSize.
        return [clusters[0].tile];
      default: {
        const significant = clusters.filter((c) => c.size >= minSize);
        if (significant.length === 0) {
          // Always keep at least the largest cluster even if it falls below minSize.
          return [clusters[0].tile];
        }
        return significant.slice(0, maxClusters).map((c) => c.tile);
      }
    }
  }

  snapshot(w: SnapshotWriter): AttackState {
    return {
      id: this._id,
      target: w.owner(this._target),
      attacker: w.player(this._attacker),
      troops: this._troops,
      sourceTile: this._sourceTile,
      frontTile: this._frontTile,
      border: w.tiles(this._border),
      borderSize: this._borderSize,
      isActive: this._isActive,
      retreating: this._retreating,
      retreated: this._retreated,
    };
  }

  /** Fills a prototype-only shell; see RestorableExecution.restoreSnapshot. */
  restoreSnapshot(s: AttackState, r: SnapshotReader): void {
    this._mg = r.game;
    this._id = s.id;
    this._target = r.owner(s.target);
    this._attacker = r.player(s.attacker);
    this._troops = s.troops;
    this._sourceTile = s.sourceTile;
    this._frontTile = s.frontTile ?? null;
    this._border = new Set(s.border);
    this._borderSize = s.borderSize;
    this._isActive = s.isActive;
    this._retreating = s.retreating;
    this._retreated = s.retreated;
    this._column = null;
  }
}

export const AttackSnapshot = snapshotType({
  name: "Attack",
  version: 1,
  schema: z.object({
    id: z.string(),
    target: zPlayerRef(),
    attacker: zPlayerRef(),
    troops: zFinite(),
    sourceTile: zTile().nullable(),
    // Optional: snapshots from before single-front attacks have none.
    frontTile: zTile().nullable().optional(),
    border: zTiles(),
    borderSize: zInt(),
    isActive: z.boolean(),
    retreating: z.boolean(),
    retreated: z.boolean(),
  }),
});
export type AttackState = z.infer<typeof AttackSnapshot.schema>;
