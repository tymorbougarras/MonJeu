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
 * keeps enough soldiers they are chased off, square by square.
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
      const block = running === null ? "nothing_lost" : "running";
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
      groups: bySquare(mg, rising.tiles),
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
    if (
      !author.isAlive() ||
      author.isFriendly(invader) ||
      mg.wars().atPeace(author, invader)
    ) {
      guerrilla.groups = [];
    } else {
      hunt(mg, invader, guerrilla);
    }
    const standing = landOf(guerrilla) / guerrilla.land;
    if (standing < BROKEN_SHARE) {
      endInfluence(mg, guerrilla, true);
      return;
    }
    const elapsed = (now - guerrilla.since) / INFLUENCE_TICKS.guerrilla;
    guerrilla.progress = Math.round(1000 * elapsed * standing);
    mg.influences().changed(guerrilla);
  },

  finish(mg, guerrilla, broken) {
    const invader = mg.playerBySmallID(guerrilla.target) as Player;
    const author = mg.playerBySmallID(guerrilla.author) as Player;
    const { tile } = guerrilla;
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
 * tile, where most was lost.
 */
function risingLand({ mg, author, tile }: InfluenceAsk): Rising | null {
  const lost = mg.influences().lostLand;
  const me = author.smallID();
  const now = mg.ticks();
  const at = tile ?? mostLost(mg, author);
  if (at === null) return null;
  const near = lost.near(me, at, GUERRILLA_AIM_RADIUS, now);
  let middle: TileRef | null = null;
  let bestD = Infinity;
  for (const t of near) {
    const d = mg.euclideanDistSquared(at, t);
    if (d < bestD && isTaken(mg, author, t)) {
      middle = t;
      bestD = d;
    }
  }
  if (middle === null) return null;
  const invader = mg.owner(middle) as Player;
  const heart = middle;
  const tiles = lost
    .near(me, heart, GUERRILLA_RADIUS, now)
    .filter((t) => mg.owner(t) === invader)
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

/** Around where `author` lost most lately, or null. */
export function mostLost(mg: Game, author: Player): TileRef | null {
  let best: TileRef | null = null;
  let most = 0;
  for (const square of mg
    .influences()
    .lostLand.squares(author.smallID(), mg.ticks())) {
    if (square.tiles > most && isTaken(mg, author, square.tile)) {
      best = square.tile;
      most = square.tiles;
    }
  }
  return best;
}

function bySquare(mg: Game, tiles: readonly TileRef[]) {
  const squares = new Map<number, TileRef[]>();
  for (const t of tiles) {
    const key = (mg.y(t) >> 3) * mg.width() + (mg.x(t) >> 3);
    const square = squares.get(key);
    if (square === undefined) squares.set(key, [t]);
    else square.push(t);
  }
  return [...squares.values()].map((square) => ({
    tiles: square,
    hunted: 0,
    chased: false,
  }));
}

function landOf(guerrilla: InfluenceOf<"guerrilla">): number {
  let land = 0;
  for (const g of guerrilla.groups) if (!g.chased) land += g.tiles.length;
  return land;
}

/** Soldiers standing where they rise chase them off. */
function hunt(
  mg: Game,
  invader: Player,
  guerrilla: InfluenceOf<"guerrilla">,
): void {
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
    // A whole square's worth, however little of it is contested.
    const enough = average * HUNT_DENSITY * 64;
    group.hunted =
      soldiers >= enough
        ? group.hunted + LOOK_TICKS
        : Math.max(0, group.hunted - LOOK_TICKS);
    if (group.hunted >= HUNT_TICKS) group.chased = true;
  }
}

/** `tiles` are `author`'s again, and stand for a while even if cut off. */
function takeBack(mg: Game, author: Player, tiles: readonly TileRef[]): void {
  const density =
    (author.troops() / Math.max(1, author.numTilesOwned())) * HOLD_DENSITY;
  for (const t of tiles) author.conquer(t);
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
