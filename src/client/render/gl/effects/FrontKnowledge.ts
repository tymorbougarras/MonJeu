/**
 * What the renderer already has, put as FrontLines asks for it: who owns a
 * tile, who attacks whom, and how many troops really stand somewhere.
 */

import type { PlayerState } from "../../types";
import type { ArmyTintState } from "../passes/ArmyTint";
import type { FrontSense } from "./FrontLines";
import { greatArmy } from "./warHeat";

/** The darkest a cell gets is this many times its country's average
 *  (ArmyField.DARKEST_DENSITY). */
const DARKEST = 2;

export class FrontKnowledge implements FrontSense {
  players: ReadonlyMap<number, PlayerState> = new Map();
  armies: ArmyTintState | null = null;
  private readonly attacks = new Map<number, number>();
  /** Attacks that turn back. */
  private readonly homeward = new Set<number>();
  /** Troops of each country, those under way included. */
  private readonly whole = new Map<number, number>();
  private average = 1;
  private largest = 1;
  /** smallID of the player, 0 when nobody plays. */
  private player = 0;

  constructor(readonly ownerAt: (x: number, y: number) => number) {}

  /** Once a tick, before the fronts are judged. */
  refresh(): void {
    this.attacks.clear();
    this.homeward.clear();
    this.whole.clear();
    let troops = 0;
    let tiles = 0;
    for (const [id, p] of this.players) {
      if (!p.isAlive) continue;
      troops += p.troops;
      tiles += p.tilesOwned;
      let army = p.troops;
      for (const a of p.outgoingAttacks) {
        army += a.troops;
        const key = a.attackerID * 65536 + a.targetID;
        if (a.retreating) {
          this.homeward.add(key);
          continue;
        }
        this.attacks.set(key, (this.attacks.get(key) ?? 0) + a.troops);
      }
      this.whole.set(id, army);
    }
    if (tiles > 0) this.average = troops / tiles;
    this.largest = greatArmy(this.whole.values());
  }

  setPlayer(smallID: number): void {
    this.player = smallID;
  }

  /** The player; nobody once they are out: they watch. */
  me(): number {
    return this.whole.has(this.player) ? this.player : 0;
  }

  home(owner: number): number {
    return this.players.get(owner)?.troops ?? 0;
  }

  army(owner: number): number {
    return this.whole.get(owner) ?? 0;
  }

  great(): number {
    return this.largest;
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

  /** Whether what `a` threw at `b` comes home. */
  retreats(a: number, b: number): boolean {
    return this.homeward.has(a * 65536 + b);
  }

  /** Whether peace or an alliance keeps the two apart, as far as is known:
   *  only a person's peaces are told. */
  barred(a: number, b: number, tick: number): boolean {
    const [p, q] = [this.players.get(a), this.players.get(b)];
    if (p === undefined || q === undefined) return false;
    const signed = (of: PlayerState, other: number) =>
      of.diplomacy?.peaces.some((s) => s.with === other && s.until > tick) ??
      false;
    return p.allies.includes(b) || signed(p, b) || signed(q, a);
  }

  usual(): number {
    return this.average;
  }

  tilesOf(owner: number): number {
    return this.players.get(owner)?.tilesOwned ?? 0;
  }
}
