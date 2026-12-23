import {
  type ArmyBoat,
  type ArmyColumn,
  type ArmyFieldUpdate,
  ColumnState,
} from "@sovnation/engine-api/game/GameUpdates";
import type { Column } from "./ArmyColumns";
import type { ArmyField, PlayerField, Walkers } from "./ArmyField";
import { sum } from "./ArmyPull";
import type { Game } from "./Game";

/**
 * SovNation: what the screens are told of the soldiers on the move, and of
 * those who fight: every group where the calculation has it, every column with
 * its number. Reads the armies, changes nothing.
 */
export function armyNews(
  mg: Game,
  field: ArmyField,
): Pick<ArmyFieldUpdate, "walkers" | "columns" | "boats" | "fights"> {
  const walkers: number[] = [];
  const columns: ArmyColumn[] = [];
  const boats: ArmyBoat[] = [];
  const fights: number[] = [];
  for (const f of field.allFields()) {
    const p = mg.playerBySmallID(f.smallID);
    if (!p.isPlayer() || !p.isAlive()) continue;
    walkersOf(field, f, walkers);
    for (const o of f.orders) {
      if (o.boat === null) continue;
      const all = sum(o.carried);
      boats.push({
        owner: f.smallID,
        at: o.boat.coast,
        to: o.boat.to,
        there: Math.round(o.landed),
        coming: Math.round(Math.max(0, all - o.landed)),
        left: field.boatLeavesIn(o),
      });
    }
    for (const col of f.columns) {
      if (col.gone || col.total() < 1) continue;
      columns.push({
        id: col.id,
        attack: col.attack,
        owner: f.smallID,
        target: col.target,
        front: Math.round(col.atFront()),
        coming: Math.round(col.coming()),
        state: stateOf(col),
        at: col.front,
      });
      for (let i = 0; i < col.fights.length; i += 3) {
        const [cell, ratio, back] = col.fights.slice(i, i + 3);
        if (!(ratio > 0)) continue;
        fights.push(cell, f.smallID, col.target, round(ratio), round(back));
      }
    }
  }
  return { walkers: Float32Array.from(walkers), columns, boats, fights };
}

/** Adds every group of one army on the move (ArmyFieldUpdate.walkers). */
export function walkersOf(
  field: ArmyField,
  f: PlayerField,
  walkers: number[],
): void {
  const tell = (w: Walkers, column: number) => {
    for (const [c, m] of w.carried) {
      if (m < 1) continue;
      // Those who stand under G, or where H sent them, are in the shade.
      if (column === 0 && !w.next.has(c)) continue;
      const next = w.next.get(c) ?? c;
      const into = next === c ? 0 : (w.prog.get(c) ?? 0);
      const pace = round(field.paceOf(f, c, next));
      walkers.push(
        f.smallID,
        column,
        c,
        next,
        round(into),
        Math.round(m),
        pace,
      );
    }
  };
  for (const o of f.orders) tell(o, 0);
  for (const col of f.columns) tell(col, col.id);
}

function stateOf(col: Column): ColumnState {
  if (col.target === 0 || col.way > 0) return ColumnState.Advances;
  return col.way < 0 ? ColumnState.FallsBack : ColumnState.Holds;
}

function round(n: number): number {
  return Math.round(Math.min(n, 1e6) * 100) / 100;
}
