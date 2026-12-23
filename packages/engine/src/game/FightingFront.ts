import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Game, Player } from "./Game";

/** SovNation: where two countries fight on land, in a few tiles. */

/** Tiles kept of each side's attacks. */
const SAMPLES = 16;

interface Known {
  tick: number;
  of: Map<number, readonly TileRef[]>;
}
const known = new WeakMap<Game, Known>();

/**
 * A few tiles, evenly spread, of the ground `a` and `b` are fighting over, in
 * both directions; none where no attack runs. Kept for the rest of the tick.
 */
export function fightingFront(
  mg: Game,
  a: Player,
  b: Player,
  /** Asked from outside a tick: leaves no trace. */
  peek = false,
): readonly TileRef[] {
  if (peek) return [...samplesOf(a, b), ...samplesOf(b, a)];
  const tick = mg.ticks();
  let now = known.get(mg);
  if (now === undefined || now.tick !== tick) {
    now = { tick, of: new Map() };
    known.set(mg, now);
  }
  const low = Math.min(a.smallID(), b.smallID());
  const key = low * 4096 + Math.max(a.smallID(), b.smallID());
  let front = now.of.get(key);
  if (front === undefined) {
    front = [...samplesOf(a, b), ...samplesOf(b, a)];
    now.of.set(key, front);
  }
  return front;
}

function samplesOf(attacker: Player, defender: Player): TileRef[] {
  const attacks = attacker
    .outgoingAttacks()
    .filter((a) => a.isActive() && !a.retreating() && a.target() === defender);
  let size = 0;
  for (const attack of attacks) size += attack.borderTiles().size;
  if (size === 0) return [];
  const every = Math.max(1, Math.ceil(size / SAMPLES));
  const out: TileRef[] = [];
  let i = 0;
  for (const attack of attacks) {
    for (const tile of attack.borderTiles()) {
      if (i++ % every === 0) out.push(tile);
    }
  }
  return out;
}

/** The square of the distance from `tile` to the nearest of `front`. */
export function toFrontSquared(
  mg: Game,
  front: readonly TileRef[],
  tile: TileRef,
): number {
  let best = Infinity;
  for (const f of front) {
    best = Math.min(best, mg.euclideanDistSquared(f, tile));
  }
  return best;
}
