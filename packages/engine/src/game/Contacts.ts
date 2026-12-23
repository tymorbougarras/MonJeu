import type { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import type { Game, Player } from "./Game";

/** The arrays of GameMapImpl, and what their bits say. */
interface MapArrays {
  readonly terrain: Uint8Array;
  readonly state: Uint16Array;
}
const LAND_BIT = 0x80;
/** Land of the greatest magnitude. */
const IMPASSABLE_BITS = 0x9f;
const OWNER_BITS = 0xfff;

/**
 * SovNation: where a country touches land that isn't its own, and that one
 * can walk on: its border tiles in order, each with the neighbours it has
 * there (as forEachNeighbor() tells them), then those over a crossing. The
 * two arrays go together, up to `count`.
 */
export interface Contacts {
  readonly count: number;
  readonly ours: Uint32Array;
  readonly theirs: Uint32Array;
}

/**
 * The last country read. A computer country asks for the same several times
 * while it makes up its mind, and the map doesn't change in between.
 */
class ContactReader implements Contacts {
  count = 0;
  ours = new Uint32Array(4096);
  theirs = new Uint32Array(4096);
  private player: Player | null = null;
  private map: GameMap | null = null;
  private territory = -1;
  private terrain = -1;
  private crossing = -1;

  of(mg: Game, p: Player): Contacts {
    const map = mg.map();
    const territory = mg.territoryVersion();
    const terrain = map.terrainVersion();
    const crossing = map.crossingVersion();
    if (
      this.player !== p ||
      this.map !== map ||
      this.territory !== territory ||
      this.terrain !== terrain ||
      this.crossing !== crossing
    ) {
      this.player = p;
      this.map = map;
      this.territory = territory;
      this.terrain = terrain;
      this.crossing = crossing;
      this.read(map, p);
    }
    return this;
  }

  private read(map: GameMap, p: Player): void {
    // Direct access to the terrain and the owners, same precedent as
    // ConnectedComponents: thousands of tiles, several times a tick.
    const { terrain, state } = map as unknown as MapArrays;
    const me = p.smallID();
    const width = map.width();
    const lastRow = (map.height() - 1) * width;
    const tiles = p.borderTiles().toArray();
    if (this.ours.length < 4 * tiles.length) this.grow(4 * tiles.length);
    let { ours, theirs } = this;
    let n = 0;
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      const x = t % width;
      if (t >= width && foreign(terrain, state, t - width, me)) {
        ours[n] = t;
        theirs[n++] = t - width;
      }
      if (t < lastRow && foreign(terrain, state, t + width, me)) {
        ours[n] = t;
        theirs[n++] = t + width;
      }
      if (x !== 0 && foreign(terrain, state, t - 1, me)) {
        ours[n] = t;
        theirs[n++] = t - 1;
      }
      if (x !== width - 1 && foreign(terrain, state, t + 1, me)) {
        ours[n] = t;
        theirs[n++] = t + 1;
      }
      const over = map.frontsAcross(t);
      if (over.length === 0) continue;
      const room = n + over.length + 4 * (tiles.length - i);
      if (room > ours.length) {
        this.grow(room);
        ({ ours, theirs } = this);
      }
      for (const far of over) {
        if (!foreign(terrain, state, far, me)) continue;
        ours[n] = t;
        theirs[n++] = far;
      }
    }
    this.count = n;
  }

  private grow(size: number): void {
    const { ours, theirs } = this;
    this.ours = new Uint32Array(2 * size);
    this.ours.set(ours);
    this.theirs = new Uint32Array(2 * size);
    this.theirs.set(theirs);
  }
}

function foreign(
  terrain: Uint8Array,
  state: Uint16Array,
  t: TileRef,
  me: number,
): boolean {
  if ((state[t] & OWNER_BITS) === me) return false;
  const byte = terrain[t];
  return (
    (byte & LAND_BIT) !== 0 && (byte & IMPASSABLE_BITS) !== IMPASSABLE_BITS
  );
}

const reader = new ContactReader();

/** Read it at once: the next country asked for takes its place. */
export function contactsOf(mg: Game, p: Player): Contacts {
  return reader.of(mg, p);
}

/**
 * The tile of `p`'s border an attack on `target` leaves from, by land or
 * across a bridge: the nearest to `near`, or the first when nowhere was
 * pointed at.
 */
export function borderWith(
  map: GameMap,
  p: Player,
  target: number,
  near: TileRef | null,
): TileRef | null {
  let best: TileRef | null = null;
  let least = Infinity;
  for (const t of p.borderTiles()) {
    const d = near === null ? 0 : map.euclideanDistSquared(t, near);
    if (d >= least || !touches(map, t, target)) continue;
    if (near === null) return t;
    best = t;
    least = d;
  }
  return best;
}

const nbuf: TileRef[] = [0, 0, 0, 0];

function touches(map: GameMap, t: TileRef, target: number): boolean {
  const n = map.neighbors4(t, nbuf);
  for (let i = 0; i < n; i++) {
    if (map.ownerID(nbuf[i]) === target && map.isLand(nbuf[i])) return true;
  }
  return map.frontsAcross(t).some((far) => map.ownerID(far) === target);
}
