/**
 * What the renderer already has, put as FrontLines asks for it: who owns a
 * tile, who attacks whom, and how many troops really stand somewhere.
 */

import type { PlayerState } from "../../types";
import type { ArmyTintState } from "../passes/ArmyTint";
import type { FrontSense } from "./FrontLines";

/** The darkest a cell gets is this many times its country's average
 *  (ArmyField.DARKEST_DENSITY). */
const DARKEST = 2;

export class FrontKnowledge implements FrontSense {
  players: ReadonlyMap<number, PlayerState> = new Map();
  armies: ArmyTintState | null = null;
  private readonly attacks = new Map<number, number>();
  private average = 1;

  constructor(readonly ownerAt: (x: number, y: number) => number) {}

  /** Once a tick, before the fronts are judged. */
  refresh(): void {
    this.attacks.clear();
    let troops = 0;
    let tiles = 0;
    for (const p of this.players.values()) {
      if (!p.isAlive) continue;
      troops += p.troops;
      tiles += p.tilesOwned;
      for (const a of p.outgoingAttacks) {
        if (a.retreating) continue;
        const key = a.attackerID * 65536 + a.targetID;
        this.attacks.set(key, (this.attacks.get(key) ?? 0) + a.troops);
      }
    }
    if (tiles > 0) this.average = troops / tiles;
  }

  troopsAt(owner: number, x: number, y: number): number {
    const p = this.players.get(owner);
    if (p === undefined || p.tilesOwned === 0) return 0;
    const spread = p.troops / p.tilesOwned;
    if (this.armies === null) return spread;
    const dark = this.armies.darknessAround(owner, x, y) / 255;
    return dark * DARKEST * spread;
  }

  attack(a: number, b: number): number {
    return this.attacks.get(a * 65536 + b) ?? 0;
  }

  usual(): number {
    return this.average;
  }

  tilesOf(owner: number): number {
    return this.players.get(owner)?.tilesOwned ?? 0;
  }
}
