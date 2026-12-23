import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyColumn,
  type ArmyFieldUpdate,
  ColumnState,
} from "@sovnation/engine-api/game/GameUpdates";
import { EDGE, MILITIA } from "@sovnation/engine-lib/game/Balance";
import { contactRatio } from "@sovnation/engine-lib/game/Contact";
import { type ArmyField, CELL, OrderKind } from "./ArmyField";
import type { Attack, Game, Player } from "./Game";

/**
 * SovNation: what the screens are told of the soldiers on the move, and of
 * those who fight: every group where the calculation has it, every column with
 * its number. Reads the armies, changes nothing.
 */
export function armyNews(
  mg: Game,
  field: ArmyField,
): Pick<ArmyFieldUpdate, "walkers" | "columns" | "fights"> {
  const walkers: number[] = [];
  const columns: ArmyColumn[] = [];
  const fights: number[] = [];
  for (const f of field.allFields()) {
    const p = mg.playerBySmallID(f.smallID);
    if (!p.isPlayer() || !p.isAlive()) continue;
    const mine: ArmyColumn[] = [];
    for (const a of (p as Player).outgoingAttacks()) {
      const c = a.isActive() ? columnOf(mg, field, a, fights) : null;
      if (c !== null) mine.push(c);
    }
    for (const o of f.orders) {
      let column: ArmyColumn | undefined;
      if (o.kind === OrderKind.Reinforce) {
        column = mine.find((c) => c.target === o.targetSmallID);
        if (column === undefined) {
          column = {
            id: o.id,
            attack: "",
            owner: f.smallID,
            target: o.targetSmallID,
            front: 0,
            coming: 0,
            state: ColumnState.Holds,
            at: o.target,
          };
          mine.push(column);
        }
      }
      for (const [c, m] of o.carried) {
        if (m < 1) continue;
        const next = o.next.get(c) ?? c;
        const into = next === c ? 0 : (o.prog.get(c) ?? 0);
        const n = Math.round(m);
        const pace = round(field.paceOf(o, c, next));
        walkers.push(f.smallID, column?.id ?? 0, c, next, round(into), n, pace);
        if (column !== undefined) column.coming += n;
      }
    }
    for (const c of mine) columns.push(c);
  }
  return { walkers, columns, fights };
}

function columnOf(
  mg: Game,
  field: ArmyField,
  a: Attack,
  fights: number[],
): ArmyColumn | null {
  const at = middleOf(mg, a);
  if (at === null) return null;
  const owner = a.attacker();
  const target = a.target();
  let edge = 0;
  let back = 0;
  if (target.isPlayer()) {
    const byCell = new Map<number, TileRef[]>();
    for (const t of a.borderTiles()) {
      const c = field.cellOf(t);
      const l = byCell.get(c);
      if (l === undefined) byCell.set(c, [t]);
      else l.push(t);
    }
    const all = Math.max(1, a.borderTiles().size);
    const foe = target as Player;
    for (const [c, tiles] of byCell) {
      const sent = (a.troops() * Math.min(all, 3 * tiles.length)) / all;
      const there = field.standingNear(foe, c, 1);
      const militia = MILITIA * 4.5 * CELL * CELL;
      const r = contactRatio(sent, 1, there + militia);
      const q = contactRatio(there, 1, sent + field.standingNear(owner, c, 1));
      fights.push(c, owner.smallID(), foe.smallID(), round(r), round(q));
      if (r > EDGE) edge++;
      else if (q > EDGE) back++;
    }
  }
  return {
    id: idOf(a),
    attack: a.id(),
    owner: owner.smallID(),
    target: target.smallID(),
    front: Math.round(a.troops()),
    coming: 0,
    state:
      !target.isPlayer() || edge > 0
        ? ColumnState.Advances
        : back > 0 && (target as Player).type() !== PlayerType.Bot
          ? ColumnState.FallsBack
          : ColumnState.Holds,
    at,
  };
}

/** A tile of the front, the nearest its middle. */
function middleOf(mg: Game, a: Attack): TileRef | null {
  const tiles = a.borderTiles();
  if (tiles.size === 0) return a.frontTile() ?? a.sourceTile();
  let x = 0;
  let y = 0;
  for (const t of tiles) {
    x += mg.x(t);
    y += mg.y(t);
  }
  x /= tiles.size;
  y /= tiles.size;
  let best: TileRef | null = null;
  let least = Infinity;
  for (const t of tiles) {
    const d = (mg.x(t) - x) ** 2 + (mg.y(t) - y) ** 2;
    if (d < least) {
      least = d;
      best = t;
    }
  }
  return best;
}

const ids = new WeakMap<Attack, number>();
let lastId = 1 << 20;

/** A number for an attack, for the screens only. */
function idOf(a: Attack): number {
  let id = ids.get(a);
  if (id === undefined) ids.set(a, (id = ++lastId));
  return id;
}

function round(n: number): number {
  return Math.round(Math.min(n, 1e6) * 100) / 100;
}
