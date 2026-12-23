import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  GUERRILLA_AIM_RADIUS,
  GUERRILLA_MAX_TILES,
  GUERRILLA_MIN_TILES,
  GUERRILLA_RADIUS,
  INFLUENCE_TICKS,
  influencePrice,
} from "@sovnation/engine-lib/game/InfluenceRules";
import { armyField, returnTroopsAt } from "../ArmyField";
import type { Game, Player } from "../Game";
import {
  endInfluence,
  InfluenceAsk,
  InfluenceRules,
  say,
  tell,
} from "./Influence";
import type { InfluenceOf } from "./InfluenceBook";

/**
 * SovNation "Guérilla": fighters rise on land an invader has just taken,
 * behind its front. Left alone for a minute they take it back: the land is
 * its former owner's again, with a few soldiers on it. Where the invader
 * keeps enough soldiers they are chased off, group by group.
 *
 * It is the answer to an army that rushes on and leaves nothing behind. It
 * hides nothing: everybody sees whose fighters they are. A peace between the
 * two ends it.
 */

/** How often they and the soldiers around them are looked at (ticks). */
const LOOK_TICKS = 10;
/** Soldiers have to stay this long on a square to clear it (ticks). */
const HUNT_TICKS = 50;
/**
 * What clears a square: this many times the soldiers the invader has per
 * tile on average. A border guard is more than the average already.
 */
const HUNT_DENSITY = 2;
/** Fewer than this share of them left: it is over. */
const BROKEN_SHARE = 0.15;
/** Soldiers a tile they took back starts with, as a share of the average. */
const HOLD_DENSITY = 0.6;
/** ... and all of them together, as a share of their country's army. */
const HOLD_MOST = 0.15;
/** They hold the pieces they take back for a while (Bridgehead.ts). */
const MAX_PIECES = 12;

export const guerrillaKind: InfluenceRules<"guerrilla"> = {
  aim(ask) {
    const { mg, author, factor } = ask;
    const running = ownGuerrilla(mg, author);
    const rising = risingLand(ask);
    const price = influencePrice(
      "guerrilla",
      author,
      factor,
      rising?.tiles.length ?? 0,
    );
    if (rising === null) {
      const block =
        running !== null
          ? "running"
          : risingLand(ask, true) !== null
            ? "closed_ground"
            : "nothing_lost";
      return { block, until: running?.until, price, tile: null, size: 0 };
    }
    const peace = mg.wars().peaceUntil(author, rising.invader);
    return {
      block: running !== null ? "running" : peace > 0 ? "peace" : null,
      until: running?.until ?? peace,
      price,
      tile: rising.middle,
      size: rising.tiles.length,
      on: rising.invader.smallID(),
    };
  },

  begin(ask, _aimed, paid) {
    const { mg, author } = ask;
    const rising = risingLand(ask);
    if (rising === null) return;
    const now = mg.ticks();
    const guerrilla: InfluenceOf<"guerrilla"> = {
      kind: "guerrilla",
      id: mg.influences().newID(),
      author: author.smallID(),
      target: rising.invader.smallID(),
      since: now,
      until: now + INFLUENCE_TICKS.guerrilla,
      paid,
      tile: rising.middle,
      groups: byGroup(mg, rising.tiles),
      land: rising.tiles.length,
      progress: 0,
    };
    mg.influences().add(guerrilla);
    tell(mg, guerrilla, "began");
    const seconds = INFLUENCE_TICKS.guerrilla / 10;
    say(
      mg,
      rising.invader,
      "guerrilla_on_you",
      { seconds },
      author,
      rising.middle,
    );
  },

  tick(mg, guerrilla) {
    const now = mg.ticks();
    if (now % LOOK_TICKS !== 0) return;
    const invader = mg.playerBySmallID(guerrilla.target) as Player;
    const author = mg.playerBySmallID(guerrilla.author) as Player;
    let cleared = false;
    if (
      !author.isAlive() ||
      author.isFriendly(invader) ||
      mg.wars().atPeace(author, invader)
    ) {
      guerrilla.groups = [];
    } else {
      cleared = hunt(mg, invader, guerrilla);
    }
    const standing = landOf(guerrilla) / guerrilla.land;
    if (standing < BROKEN_SHARE) {
      endInfluence(mg, guerrilla, true);
      return;
    }
    if (cleared) tell(mg, guerrilla, "running");
    const elapsed = (now - guerrilla.since) / INFLUENCE_TICKS.guerrilla;
    guerrilla.progress = Math.round(1000 * elapsed * standing);
    mg.influences().changed(guerrilla);
  },

  finish(mg, guerrilla, broken) {
    const invader = mg.playerBySmallID(guerrilla.target) as Player;
    const author = mg.playerBySmallID(guerrilla.author) as Player;
    const { tile } = guerrilla;
    if (broken && author.isAlive() && landOnceRisen(guerrilla) === 0) {
      // Nobody was beaten: a peace sent them home, or the land they rose on
      // is no longer the invader's.
      if (guerrilla.groups.length === 0) {
        say(mg, author, "guerrilla_peace", {}, invader, tile);
        say(mg, invader, "guerrilla_peace", {}, author, tile);
      } else if (mg.owner(guerrilla.tile) !== author) {
        say(mg, author, "guerrilla_land_gone", {}, invader, tile);
      }
      return;
    }
    if (broken || !author.isAlive()) {
      say(mg, author, "guerrilla_broken", {}, invader, tile);
      say(mg, invader, "guerrilla_chased", {}, author, tile);
      return;
    }
    const tiles = guerrilla.groups.flatMap((g) =>
      g.chased ? [] : g.tiles.filter((t) => mg.owner(t) === invader),
    );
    guerrilla.groups = [{ tiles, hunted: 0, chased: false }];
    takeBack(mg, author, tiles);
    const count = { count: tiles.length };
    say(mg, author, "guerrilla_won", count, invader, tile);
    say(mg, invader, "guerrilla_lost", count, author, tile);
  },
};

/** The one `author` has going, or null. */
function ownGuerrilla(
  mg: Game,
  author: Player,
): InfluenceOf<"guerrilla"> | null {
  for (const i of mg.influences().running()) {
    if (i.kind === "guerrilla" && i.author === author.smallID()) return i;
  }
  return null;
}

interface Rising {
  invader: Player;
  tiles: TileRef[];
  /** The lost tile it was aimed at. */
  middle: TileRef;
}

/**
 * The land a guerrilla ordered at `tile` would rise on: what its author lost
 * lately around the nearest lost tile, and one invader still holds. With no
 * tile, where most was lost. Nobody rises in the water, the flames or the
 * sand, unless `anyway`.
 */
function risingLand(
  { mg, author, tile }: InfluenceAsk,
  anyway = false,
): Rising | null {
  const lost = mg.influences().lostLand;
  const me = author.smallID();
  const now = mg.ticks();
  const at = tile ?? mostLost(mg, author);
  if (at === null) return null;
  const open = (t: TileRef) => anyway || mg.closedGround(t) === null;
  const near = lost.near(me, at, GUERRILLA_AIM_RADIUS, now);
  let middle: TileRef | null = null;
  let bestD = Infinity;
  for (const t of near) {
    const d = mg.euclideanDistSquared(at, t);
    if (d < bestD && isTaken(mg, author, t) && open(t)) {
      middle = t;
      bestD = d;
    }
  }
  if (middle === null) return null;
  const invader = mg.owner(middle) as Player;
  const heart = middle;
  const tiles = lost
    .near(me, heart, GUERRILLA_RADIUS, now)
    .filter((t) => mg.owner(t) === invader && open(t))
    .map((t) => ({ t, d: mg.euclideanDistSquared(heart, t) }))
    .sort((a, b) => a.d - b.d || a.t - b.t)
    .slice(0, GUERRILLA_MAX_TILES)
    .map(({ t }) => t);
  return tiles.length < GUERRILLA_MIN_TILES
    ? null
    : { invader, tiles, middle: heart };
}

/** Whether an enemy of `author` holds `tile`. */
function isTaken(mg: Game, author: Player, tile: TileRef): boolean {
  const owner = mg.owner(tile);
  return (
    owner.isPlayer() &&
    owner !== author &&
    !(owner as Player).isFriendly(author)
  );
}

/**
 * Around where `author` lost most lately, or null. Land of a country it has
 * signed a peace with only counts when nobody else holds any.
 */
export function mostLost(mg: Game, author: Player): TileRef | null {
  const best: (TileRef | null)[] = [null, null];
  const most = [0, 0];
  for (const { tile, tiles } of mg
    .influences()
    .lostLand.squares(author.smallID(), mg.ticks())) {
    if (!isTaken(mg, author, tile)) continue;
    const peace = mg.wars().atPeace(author, mg.owner(tile) as Player) ? 1 : 0;
    if (tiles <= most[peace]) continue;
    best[peace] = tile;
    most[peace] = tiles;
  }
  return best[0] ?? best[1];
}

/** Side of the squares soldiers are counted by, as a power of two. */
const SQUARE_BITS = 3;

/**
 * One group for each square of the army's grid, around a spot of its own in
 * it: the land goes to the nearest spot, so that what is taken back, or
 * cleared, never has straight edges on the map. A group's first tile is the
 * one beside its spot: that is where soldiers have to stand.
 */
function byGroup(mg: Game, tiles: readonly TileRef[]) {
  const groups = new Map<number, { tiles: TileRef[]; closest: number }>();
  const side = 1 << SQUARE_BITS;
  for (const t of tiles) {
    const x = mg.x(t);
    const y = mg.y(t);
    let key = 0;
    let nearest = Infinity;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const sx = (x >> SQUARE_BITS) + dx;
        const sy = (y >> SQUARE_BITS) + dy;
        const dice = Math.imul(sx, 73_856_093) ^ Math.imul(sy, 19_349_663);
        const px = sx * side + ((dice >>> 7) & (side - 1));
        const py = sy * side + ((dice >>> 13) & (side - 1));
        const d = (x - px) ** 2 + (y - py) ** 2;
        if (d >= nearest) continue;
        nearest = d;
        key = (sy + 1) * mg.width() + sx;
      }
    }
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { tiles: [t], closest: nearest });
    } else if (nearest < group.closest) {
      group.closest = nearest;
      group.tiles.push(group.tiles[0]);
      group.tiles[0] = t;
    } else {
      group.tiles.push(t);
    }
  }
  return [...groups.values()].map((group) => ({
    tiles: group.tiles,
    hunted: 0,
    chased: false,
  }));
}

/** The land of all who rose, those that soldiers chased off included. */
function landOnceRisen(guerrilla: InfluenceOf<"guerrilla">): number {
  return guerrilla.groups.reduce((sum, g) => sum + g.tiles.length, 0);
}

function landOf(guerrilla: InfluenceOf<"guerrilla">): number {
  let land = 0;
  for (const g of guerrilla.groups) if (!g.chased) land += g.tiles.length;
  return land;
}

/** Soldiers standing where they rise chase them off: whether some just did. */
function hunt(
  mg: Game,
  invader: Player,
  guerrilla: InfluenceOf<"guerrilla">,
): boolean {
  let cleared = false;
  const field = armyField(mg);
  const average = invader.troops() / Math.max(1, invader.numTilesOwned());
  for (const group of guerrilla.groups) {
    if (group.chased) continue;
    group.tiles = group.tiles.filter((t) => mg.owner(t) === invader);
    if (group.tiles.length === 0) {
      group.chased = true;
      continue;
    }
    const soldiers = field?.restNear(invader, group.tiles[0], 0) ?? 0;
    // A whole square's worth, however little of it is contested, and never
    // nobody: mercenaries gone home, or an army all sent to attack.
    const enough = Math.max(1, average * HUNT_DENSITY) * 64;
    group.hunted =
      soldiers >= enough
        ? group.hunted + LOOK_TICKS
        : Math.max(0, group.hunted - LOOK_TICKS);
    if (group.hunted >= HUNT_TICKS) {
      group.chased = true;
      cleared = true;
    }
  }
  return cleared;
}

/** `tiles` are `author`'s again, and stand for a while even if cut off. */
function takeBack(mg: Game, author: Player, tiles: readonly TileRef[]): void {
  for (const t of tiles) author.conquer(t);
  // A country that lost nearly everything has all its army on little land:
  // the average is the one it has with this land back.
  const army = author.troops();
  const density = Math.min(
    (army / Math.max(1, author.numTilesOwned())) * HOLD_DENSITY,
    (army * HOLD_MOST) / Math.max(1, tiles.length),
  );
  const now = mg.ticks();
  const left = new Set(tiles);
  const pieces: TileRef[][] = [];
  for (const start of tiles) {
    if (!left.delete(start)) continue;
    const piece = [start];
    for (let i = 0; i < piece.length; i++) {
      for (const n of mg.neighbors(piece[i])) {
        if (left.delete(n)) piece.push(n);
      }
    }
    pieces.push(piece);
  }
  pieces.sort((a, b) => b.length - a.length);
  for (const piece of pieces.slice(0, MAX_PIECES)) {
    const middle = piece[Math.floor(piece.length / 2)];
    author.bridgeheads.push({ tile: middle, since: now, heldAt: now });
    returnTroopsAt(
      mg,
      author,
      middle,
      Math.floor(piece.length * density),
      true,
    );
  }
}
