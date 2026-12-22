import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { Gold, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  WONDER_HOLD_TICKS,
  wonderGoldPermille,
  WONDERS,
  wonderTiles,
} from "@sovnation/engine-lib/game/Wonders";
import { zInt, zPlayerRef } from "@sovnation/engine-lib/snapshot/SnapshotType";
import { z } from "zod";
import { Execution, Game, Player } from "../game/Game";
import { giftsSincePaid } from "../game/WonderState";
import { execSnapshotType } from "../snapshot/ExecutionSnapshot";
import type {
  ExecRecord,
  SnapshotReader,
  SnapshotWriter,
} from "../snapshot/SnapshotContext";

/** How often it looks at who owns the land, and pays. */
const EVERY_TICKS = 10;

interface Wonder {
  /** Small id of who owns its land; 0 for nobody, or a tribe. */
  owner: number;
  /** Tick they took it. */
  since: number;
  /** Kept long enough: it pays. */
  held: boolean;
}

/**
 * Follows who owns the thirteen wonders and pays those who hold them (see
 * Wonders.ts). One per game, on the Earth map.
 */
export class WonderExecution implements Execution {
  private active = true;
  private mg: Game | null = null;
  /** By number in WONDERS. */
  private wonders: Wonder[] = WONDERS.map(() => ({
    owner: 0,
    since: 0,
    held: false,
  }));
  /** Holder (small id) and what they had earned in all when last paid. */
  private paid = new Map<number, Gold>();
  private spots: (TileRef | null)[] = [];
  /** Whether the clients were told where things stand (again after a resume). */
  private told = false;

  init(mg: Game, _ticks: number): void {
    this.mg = mg;
    if (!mg.config().wonders()) this.active = false;
  }

  tick(ticks: number): void {
    const mg = this.mg;
    if (mg === null) throw new Error("Not initialized");
    const looks = ticks % EVERY_TICKS === 0;
    if (!looks && this.told) return;
    if (this.spots.length === 0) this.spots = wonderTiles(mg.map());
    // What was earned until now is paid at what was held until now.
    if (looks) this.pay();
    for (let i = 0; i < WONDERS.length; i++) {
      const tile = this.spots[i];
      if (tile === null) continue;
      const w = this.wonders[i];
      const before = w.owner;
      const news = looks && this.look(w, tile, ticks);
      if (news || !this.told) {
        mg.addUpdate({
          type: GameUpdateType.Wonder,
          wonder: i,
          tile,
          owner: w.owner,
          before,
          since: w.since,
          held: w.held,
        });
      }
    }
    this.told = true;
    // New holders earn from now on.
    for (const { owner, held } of this.wonders) {
      if (!held || this.paid.has(owner)) continue;
      this.paid.set(owner, this.player(owner).goldEarned());
    }
  }

  /** Who has the land now, and whether that is news. */
  private look(w: Wonder, tile: TileRef, ticks: number): boolean {
    const owner = this.ownerOf(tile);
    if (owner !== w.owner) {
      w.owner = owner;
      w.since = ticks;
      w.held = false;
      return true;
    }
    if (owner === 0 || w.held || ticks - w.since < WONDER_HOLD_TICKS) {
      return false;
    }
    w.held = true;
    return true;
  }

  /** Who holds how many: only the wonders that pay. */
  private counts(): Map<number, number> {
    const counts = new Map<number, number>();
    for (const { owner, held } of this.wonders) {
      if (held) counts.set(owner, (counts.get(owner) ?? 0) + 1);
    }
    return counts;
  }

  private pay(): void {
    const mg = this.mg!;
    const gifts = giftsSincePaid(mg);
    const counts = this.counts();
    for (const [id, before] of [...this.paid]) {
      const held = counts.get(id) ?? 0;
      if (held === 0) {
        this.paid.delete(id);
        continue;
      }
      const player = this.player(id);
      const earned = player.goldEarned() - before - (gifts.get(id) ?? 0n);
      const bonus = (earned * BigInt(wonderGoldPermille(held))) / 1000n;
      if (bonus > 0n) player.addGold(bonus);
      this.paid.set(id, player.goldEarned());
    }
    gifts.clear();
  }

  private player(id: number): Player {
    return this.mg!.playerBySmallID(id) as Player;
  }

  /** Tribes own land but hold no wonder: they have no use for gold. */
  private ownerOf(tile: TileRef): number {
    const owner = this.mg!.owner(tile);
    if (!owner.isPlayer() || owner.type() === PlayerType.Bot) return 0;
    return owner.smallID();
  }

  isActive(): boolean {
    return this.active;
  }

  activeDuringSpawnPhase(): boolean {
    return false;
  }

  snapshot(_w: SnapshotWriter): ExecRecord {
    return WonderSnapshot.write({
      active: this.active,
      initialized: this.mg !== null,
      wonders: this.wonders.map((w) => ({ ...w })),
      paid: [...this.paid],
      gifts: this.mg === null ? [] : [...giftsSincePaid(this.mg)],
    });
  }

  restoreSnapshot(s: WonderState, r: SnapshotReader): void {
    this.active = s.active;
    this.mg = s.initialized ? r.game : null;
    // A wonder added since the game was saved starts with nobody.
    this.wonders = WONDERS.map(
      (_, i) => s.wonders[i] ?? { owner: 0, since: 0, held: false },
    );
    this.paid = new Map(s.paid);
    this.spots = [];
    this.told = false;
    const gifts = giftsSincePaid(r.game);
    gifts.clear();
    for (const [id, gold] of s.gifts) gifts.set(id, gold);
  }
}

const WonderStateSchema = z.object({
  active: z.boolean(),
  initialized: z.boolean(),
  wonders: z.array(
    z.object({ owner: zPlayerRef(), since: zInt(), held: z.boolean() }),
  ),
  paid: z.array(z.tuple([zPlayerRef(), z.bigint()])),
  gifts: z.array(z.tuple([zPlayerRef(), z.bigint()])),
});
type WonderState = z.infer<typeof WonderStateSchema>;

export const WonderSnapshot = execSnapshotType({
  name: "Wonder",
  version: 1,
  schema: WonderStateSchema,
  cls: () => WonderExecution,
});
