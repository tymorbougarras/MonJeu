/**
 * Wild — the life of the land between the towns: woods and herds from the
 * first day, then hamlets, orchards and mills where people have lived in
 * peace for a while, then the wind turbines of the last hours. None of it is
 * known to the game.
 *
 * The map is cut in glades, one scene to each at most. What a glade draws from
 * the decks of its region (Decks.ts) never changes; how far it has grown
 * depends on how long its land has been held. Whoever builds takes the ground
 * (Held.Wild), and war burns what people worked on, and breaks their houses
 * (Ravages.ts).
 */

import {
  Age,
  type Deck,
  DECKS,
  joins,
  type Kind,
  type KindName,
  KINDS,
  type Piece,
  type Put,
  SHARED,
  SHORE,
  SIGHTS,
  type Spread,
  WATERS,
  type Where,
} from "./Decks";
import { Dice, dice, smooth } from "./Dice";
import { HEM } from "./Estate";
import { material } from "./Paints";
import { brokenOf, type Picture, PX, picture } from "./PlaceAtlas";
import {
  type Bundle,
  bundleOf,
  type Claim,
  type Claims,
  Dress,
  Ground,
  grown,
  Held,
  type Land,
  overlap,
  type Patch,
  type Rect,
  ROAM,
  solid,
  Spare,
  State,
  Wood,
} from "./Plan";
import { earthAt, STYLES } from "./Styles";

/** Side of a glade, tiles. */
export const GLADE = 14;
/** How far a wood may go into the next glades, pixels (ground.frag.glsl). */
const STRAY = 46;
/** Side of the land that has one sight at most, glades. */
const APART = 4;
/** How often it has one. */
const SEEN = 0.8;
/** Share of it that a slower PC does without first. */
const FIRST_TO_GO = 0.4;
/** Below this zoom none of it would show. */
export const WILD_FROM_ZOOM = 1.7;
/** Bundles of the wild belong to no building. */
export const NOBODY = -2;

/** Seconds of the game a glade is held before it reaches an age. */
const HELD: readonly number[] = [0, 130, 620, 1450];
/** ...and as many again, by chance. */
const LATER: readonly number[] = [0, 240, 480, 700];
/** How near a town must be for the last two, tiles. */
const TOWN: readonly number[] = [0, 0, 55, 42];
/** A glade in view is looked at again after this long, seconds. */
const LOOK = 2.5;
/** Seconds before anything grows where it burnt, or was built over. */
const FALLOW = 70;
const CROWDED = 25;
/** How long a burnt village smokes, and how often a conquest burns one. */
const EMBERS = 45;
const BURNT = 0.45;
/** Share of the sea that has something on it, near the shore and far out. */
const AT_SEA = 0.16;
const FAR_OUT = 0.07;

interface Glade {
  key: number;
  kind: Kind | null;
  name?: KindName;
  deck: Deck;
  style: number;
  /** Its middle, tiles. */
  x: number;
  y: number;
  /** Which of its ages stands, -1 none. */
  stage: number;
  bundle: Bundle | null;
  /** Not looked at before then, seconds of the clock. */
  due: number;
  /** Nothing new before then. */
  fallow: number;
  /** When it was last in view. */
  seen: number;
  /** The village that a bomb took. */
  lost?: Bundle;
}

/** Where the wild is put up and taken down (PlaceMap.ts). */
export interface Wilderness {
  readonly land: Land;
  readonly claims: Claims;
  /** At these seconds of the clock. */
  put(bundle: Bundle, born: number): void;
  clear(bundle: Bundle, gone: number): void;
  /** What war and peace have made of its houses by now. */
  weather(bundle: Bundle): void;
  /** A bomb took a house of it, or what stood there before; `luck`: some come
   *  back sooner than others. */
  bereft(bundle: Bundle, luck: number): boolean;
  /** A town of `owner`'s within so many tiles. */
  townNear(x: number, y: number, owner: number, within: number): boolean;
}

const isHouse = (p: Picture): boolean => brokenOf(p).length > 0;

/** 0..1: how likely trees are there. */
const woodedAt = (x: number, y: number): number =>
  smooth(x / 52, y / 52, 71) * 0.7 + smooth(x / 19, y / 19, 72) * 0.3;

export class Wild {
  private readonly glades = new Map<number, Glade>();
  private readonly wide: number;
  private readonly tall: number;
  /** The tile each glade is judged by. */
  private readonly hearts: Uint32Array;
  /** Since when it is held, seconds of the game; -1 not known, -2 it isn't. */
  private readonly since: Float32Array;
  /** Seconds of the game. */
  private clock = 0;

  constructor(
    private readonly at: Wilderness,
    private readonly mapW: number,
    private readonly mapH: number,
    private readonly long: number,
  ) {
    this.wide = Math.ceil(mapW / GLADE);
    this.tall = Math.ceil(mapH / GLADE);
    const n = this.wide * this.tall;
    this.hearts = new Uint32Array(n);
    this.since = new Float32Array(n).fill(-1);
    for (let key = 0; key < n; key++) {
      const x = this.along(key % this.wide, key, 1, mapW);
      const y = this.along(Math.floor(key / this.wide), key, 2, mapH);
      this.hearts[key] = y * mapW + x;
    }
  }

  /** Off the middle of its square, so that no grid shows. */
  private along(cell: number, key: number, die: number, end: number): number {
    const off = Math.floor((0.25 + 0.5 * dice(key, die)) * GLADE);
    return Math.min(end - 1, cell * GLADE + off);
  }

  /** The game goes on; seconds of it. */
  tick(clock: number): void {
    this.clock = clock;
  }

  /** A tile changed hands. */
  taken(x: number, y: number, now: () => number): void {
    const key = Math.floor(y / GLADE) * this.wide + Math.floor(x / GLADE);
    if (this.hearts[key] !== y * this.mapW + x) return;
    if (this.at.land.ownerAt(x, y) === 0) {
      this.since[key] = -2;
      return;
    }
    if (this.since[key] === -2 || this.clock < 30) {
      this.since[key] = this.clock;
      return;
    }
    if (this.since[key] === -1) this.since[key] = 0;
    this.conquered(key, now());
  }

  /** What scene that is, near this tile; undefined when it is none of them. */
  kindOf(bundle: Bundle, x: number, y: number): KindName | undefined {
    const [i, j] = [Math.floor(x / GLADE), Math.floor(y / GLADE)];
    for (let b = j - 1; b <= j + 1; b++) {
      for (let a = i - 1; a <= i + 1; a++) {
        const g = this.glades.get(b * this.wide + a);
        if (g !== undefined && g.bundle === bundle) return g.name;
      }
    }
    return undefined;
  }

  /** Tracks were laid or taken up in these rows of tiles. */
  railsLaid(
    from: number,
    to: number,
    crossed: (c: Claim) => boolean,
    now: number,
  ): void {
    for (const { y, bundle } of this.glades.values()) {
      if (bundle?.standing !== true) continue;
      if (y < from - GLADE || y > to + GLADE) continue;
      if (bundle.claims.some(crossed)) this.at.clear(bundle, now);
    }
  }

  /**
   * War went over it: some of what people worked on burns. Their houses are
   * not so easily gone, they break one by one (Ravages.ts).
   */
  private conquered(key: number, now: number): void {
    const g = this.glades.get(key);
    if (g?.bundle?.standing !== true || g.kind?.lived !== true) return;
    if (g.bundle.things.some((t) => isHouse(t.whole ?? t.picture))) return;
    if (dice(key, Math.floor(this.clock)) > BURNT) return;
    const embers = bundleOf(NOBODY);
    for (const t of g.bundle.things) {
      if (t.roam || t.wild === false) continue;
      const left = dice(t.x, t.y);
      if (left < 0.4 || t.picture.plot[0] < 6) continue;
      embers.things.push({
        ...t,
        picture: picture(left < 0.55 ? "ruin2" : "rubble"),
        state: State.Well,
      });
      embers.patches.push({
        ...this.patch(g, Ground.Rubble, "soil", {
          x: t.x - 11,
          y: t.y - 13,
          w: 22,
          h: 17,
        }),
      });
      if (embers.things.length === 3) break;
    }
    this.at.clear(g.bundle, now + 0.1);
    g.bundle = null;
    g.stage = -1;
    g.fallow = now + EMBERS + 20;
    // The young ones have to start over.
    this.since[key] = Math.max(0, this.clock - HELD[Age.Settled] + EMBERS);
    if (embers.things.length === 0) return;
    this.at.put(embers, now + 0.2);
    this.at.clear(embers, now + EMBERS + dice(key, 8) * 15);
  }

  /** What is in view (tiles) grows, until `until` (performance.now()). */
  work(
    view: { minX: number; minY: number; maxX: number; maxY: number },
    now: number,
    until: number,
  ): boolean {
    const cell = (v: number, end: number) =>
      Math.min(end - 1, Math.max(0, Math.floor(v / GLADE)));
    const x0 = cell(view.minX, this.wide);
    const x1 = cell(view.maxX, this.wide);
    const y1 = cell(view.maxY, this.tall);
    for (let y = cell(view.minY, this.tall); y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const key = y * this.wide + x;
        const g = this.glades.get(key) ?? this.found(key);
        if (g.kind === null || g.due > now) continue;
        this.tend(g, now);
        g.due = now + LOOK * (0.7 + 0.6 * dice(key, 6));
        g.seen = now;
        if (performance.now() > until) return true;
      }
    }
    return false;
  }

  /** Whether a glade is a wood that joins those around it, if it exists. */
  isWood(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.wide || y >= this.tall) return false;
    const key = y * this.wide + x;
    const { kind } = this.glades.get(key) ?? this.found(key);
    return kind !== null && joins(kind);
  }

  private found(key: number): Glade {
    const x = this.hearts[key] % this.mapW;
    const y = Math.floor(this.hearts[key] / this.mapW);
    const style = this.at.land.styleAt(x, y);
    const deck = DECKS[STYLES[style].name];
    const g: Glade = {
      key,
      kind: null,
      deck,
      style,
      x,
      y,
      stage: -1,
      bundle: null,
      due: 0,
      fallow: 0,
      seen: -1,
    };
    const name = this.draw(g);
    if (name !== null) {
      g.kind = KINDS[name];
      g.name = name;
    }
    this.glades.set(key, g);
    return g;
  }

  // ------------------------------------------------------------- what it is

  private draw({ key, deck, x, y }: Glade): KindName | null {
    const { land } = this.at;
    const roll = new Dice(key, 40);
    const [lat, lon] = earthAt(x, y, this.mapW, this.mapH);
    const height = land.heightAt(x, y);
    const fits = (name: KindName) => {
      const { where, lat: la, lon: lo }: Kind = KINDS[name];
      if (la !== undefined && (lat < la[0] || lat > la[1])) return false;
      if (lo !== undefined && (lon < lo[0] || lon > lo[1])) return false;
      return this.lies(where, x, y, height);
    };
    if (!land.isLand(x, y)) {
      const far = height > 8;
      if (roll.next() > (far ? FAR_OUT : AT_SEA)) return null;
      const list = [...WATERS, ...(far ? [] : [deck.boat, deck.boat])];
      const some = list.filter(fits);
      return some.length > 0 ? roll.pick(some) : null;
    }
    const sight = this.sight(key, deck);
    if (sight !== null && fits(sight)) return sight;
    // Woods are where they are for many glades around.
    if (
      deck.woods !== null &&
      height < 22 &&
      woodedAt(x, y) < 0.17 + 0.52 * deck.wooded
    ) {
      return deck.woods;
    }
    const barren = height >= 20 ? 0.6 : 1;
    if (roll.next() > deck.life * barren) return null;
    // The shore has its own ways.
    if (roll.next() < 0.6) {
      const own = deck.own.filter((n) => KINDS[n].where === "coast");
      const list = [...SHORE, ...own, ...own].filter(fits);
      if (list.length > 0) return roll.pick(list);
    }
    for (let i = 0; i < 6; i++) {
      const name = roll.pick(roll.next() < 0.5 ? deck.own : SHARED);
      if (KINDS[name].where !== "coast" && fits(name)) return name;
    }
    return null;
  }

  /** What is worth the journey, if this is the glade it is in. */
  private sight(key: number, { sights }: Deck): KindName | null {
    const x = key % this.wide;
    const y = Math.floor(key / this.wide);
    const block = Math.floor(y / APART) * this.wide + Math.floor(x / APART);
    const one = Math.floor(dice(block, 81) * APART * APART);
    if (one !== (y % APART) * APART + (x % APART)) return null;
    const roll = new Dice(block, 82);
    if (roll.next() > SEEN) return null;
    return roll.pick(sights.length > 0 ? sights : SIGHTS);
  }

  private lies(where: Where, x: number, y: number, height: number): boolean {
    const { land } = this.at;
    const dry = land.isLand(x, y);
    switch (where) {
      case "sea":
        return !dry;
      case "deep":
        return !dry && height > 8;
      case "land":
        return dry && height < 20;
      case "plain":
        return dry && height < 10;
      case "hills":
        return dry && height >= 8;
      case "peaks":
        return dry && height >= 18;
      case "coast":
        if (!dry || height >= 10) return false;
        for (const r of [3, 5]) {
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const wx = Math.round(x + Math.cos(a) * r);
            const wy = Math.round(y + Math.sin(a) * r);
            // A river is no shore.
            if (!land.isLand(wx, wy) && land.heightAt(wx, wy) > 0) return true;
          }
        }
        return false;
    }
  }

  // ---------------------------------------------------------- how it grows

  private tend(g: Glade, now: number): void {
    if (g.bundle !== null && !g.bundle.standing) {
      // Burnt, or built over.
      const burnt = this.at.land.ownerAt(g.x, g.y) === 0;
      g.fallow = now + (burnt ? FALLOW : CROWDED);
      g.lost = g.bundle;
      g.bundle = null;
      g.stage = -1;
    }
    if (g.bundle !== null) {
      this.at.weather(g.bundle);
      // Nobody builds on before all of it is whole again.
      if (g.bundle.harmed) return;
    }
    if (now < g.fallow) return;
    const luck = dice(g.key, 31);
    if (g.lost !== undefined) {
      if (this.at.bereft(g.lost, luck)) {
        g.fallow = now + CROWDED;
        return;
      }
      g.lost = undefined;
    }
    const age = this.ageOf(g);
    const { ages } = g.kind!;
    let stage = -1;
    while (stage + 1 < ages.length && ages[stage + 1][0] <= age) stage++;
    if (stage <= g.stage) return;
    const next = this.scene(g, ages[stage][1], stage);
    // It has been so for a while if nobody was looking.
    const fresh = g.seen >= 0 && now - g.seen < 2 * LOOK;
    const at = fresh ? now : this.long;
    // People come back to burnt land last (Ravages.ts).
    if (next === null || (g.bundle === null && this.at.bereft(next, luck))) {
      g.fallow = now + CROWDED;
      return;
    }
    if (g.bundle !== null) this.at.clear(g.bundle, at);
    this.at.put(next, fresh && g.bundle !== null ? at + 0.4 : at);
    g.bundle = next;
    g.stage = stage;
  }

  private ageOf({ key, x, y }: Glade): Age {
    const owner = this.at.land.ownerAt(x, y);
    const since = this.since[key];
    if (owner === 0 || since === -2) return Age.Wild;
    const held = this.clock - Math.max(0, since);
    let age = Age.Wild;
    for (const next of [Age.Settled, Age.Grown, Age.Modern]) {
      if (held < HELD[next] + LATER[next] * dice(key, next, 5)) break;
      const near = TOWN[next];
      if (near > 0 && !this.at.townNear(x, y, owner, near)) break;
      age = next;
    }
    return age;
  }

  // ------------------------------------------------------------- the scene

  /** Everything of one age of a glade, or null when there is no room. */
  private scene(
    g: Glade,
    pieces: readonly Piece[],
    stage: number,
  ): Bundle | null {
    const b = bundleOf(NOBODY);
    const roll = new Dice(g.key, 60 + stage);
    for (const piece of pieces) {
      if ("lay" in piece) this.lay(b, g, piece);
      else if (!this.put(b, g, piece, roll) && piece.within === 0) return null;
    }
    if (b.things.length === 0 && b.patches.length === 0) return null;
    b.things.sort((p, q) => p.y - q.y);
    const spare = dice(g.key, 90) < FIRST_TO_GO ? Spare.Early : Spare.Late;
    for (const what of [...b.things, ...b.patches]) what.spare = spare;
    return b;
  }

  private lay(b: Bundle, g: Glade, s: Spread): void {
    const wood = s.lay === Ground.Forest;
    const joined = wood && s.dress === Wood.Joined;
    const [dx, dy] = s.at ?? [0, 0];
    const side = GLADE * PX;
    const r: Rect = joined
      ? {
          x: (g.key % this.wide) * side,
          y: Math.floor(g.key / this.wide) * side,
          w: side,
          h: side,
        }
      : {
          x: (g.x + 0.5) * PX + dx - s.w / 2,
          y: (g.y + 0.5) * PX + dy - s.h / 2,
          w: s.w,
          h: s.h,
        };
    const core = grown(r, -r.w * 0.18);
    if (!solid(this.at.land, core)) return;
    // Woods run into one another, other things keep apart.
    // A road may run through anything but water.
    const road = s.lay !== Ground.Pond;
    if (!this.clear(core, g, wood, road)) return;
    // Fields end in whole pieces, a little inside their square.
    const more = joined ? STRAY : s.lay === Ground.Pond ? 0 : HEM;
    const all = grown(r, more);
    const patch = this.patch(g, s.lay, s.of ?? "soil", all, s.dress);
    if (joined) {
      // Trees need neither of the two: they tell the shader its neighbours.
      const sides = this.woodsRound(g.key);
      patch.material = sides & 63;
      patch.wide = sides >> 6;
    }
    b.patches.push(patch);
    // Things may stand in it, other glades' may not.
    b.claims.push({ ...core, held: Held.Wild, bundle: b, soft: road });
  }

  /** Which of the eight glades round it are woods too, a bit for each. */
  private woodsRound(key: number): number {
    const x = key % this.wide;
    const y = Math.floor(key / this.wide);
    let sides = 0;
    let bit = 1;
    for (let j = y - 1; j <= y + 1; j++) {
      for (let i = x - 1; i <= x + 1; i++) {
        if (i === x && j === y) continue;
        if (i >= 0 && j >= 0 && i < this.wide && j < this.tall) {
          const at = j * this.wide + i;
          const { kind } = this.glades.get(at) ?? this.found(at);
          if (kind !== null && joins(kind)) sides |= bit;
        }
        bit <<= 1;
      }
    }
    return sides;
  }

  private patch(
    g: Glade,
    kind: Ground,
    of: string,
    r: Rect,
    dress: Patch["dress"] = Dress.Plain,
  ): Patch {
    return {
      ...r,
      kind,
      material: material(of),
      wide: 0,
      dress,
      only: 0,
      seed: Math.floor(dice(g.key, 7) * 0xffff),
      style: g.style,
      least: kind === Ground.Yard ? 2.6 : 1.8,
      born: 0,
      gone: 0,
      wild: true,
    };
  }

  /** Puts them where there is room; false when there was none for any. */
  private put(b: Bundle, g: Glade, piece: Put, roll: Dice): boolean {
    const [least, most] = piece.n ?? [1, 1];
    const n = roll.whole(least, most);
    const within = piece.within ?? 12;
    const mid = { x: (g.x + 0.5) * PX, y: (g.y + 0.5) * PX + 4 };
    const way = roll.next() * Math.PI;
    let placed = 0;
    // A file keeps one name; others take one each.
    const lead = this.named(g, roll.pick(piece.put), roll);
    if (piece.file && piece.roam) {
      return this.caravan(b, g, piece, lead, n, mid);
    }
    for (let i = 0; i < n; i++) {
      const p = piece.file ? lead : this.named(g, roll.pick(piece.put), roll);
      for (let tries = 0; tries < 9; tries++) {
        const a = piece.file ? way : roll.next() * Math.PI * 2;
        const far = piece.file
          ? (i - (n - 1) / 2) * (p.plot[0] + 5)
          : within * Math.sqrt(roll.next());
        const x = Math.round(mid.x + Math.cos(a) * far);
        const y = Math.round(mid.y + Math.sin(a) * far * 0.8);
        if (!this.stand(b, g, piece, p, x, y, roll.whole(0, 255))) continue;
        placed++;
        break;
      }
    }
    return placed > 0;
  }

  /** One after the other on the same round. */
  private caravan(
    b: Bundle,
    g: Glade,
    piece: Put,
    p: Picture,
    n: number,
    { x, y }: { x: number; y: number },
  ): boolean {
    const from = Math.floor(dice(g.key, 9) * 256);
    // So far apart on the round, in 256ths of it.
    const step = Math.ceil((256 * 8) / (2 * Math.PI * ROAM * piece.roam!));
    let placed = false;
    for (let i = 0; i < n; i++) {
      const at = [Math.round(x), Math.round(y)] as const;
      if (!this.stand(b, g, piece, p, ...at, (from + i * step) & 255, i > 0)) {
        return placed;
      }
      placed = true;
    }
    return placed;
  }

  private named(g: Glade, name: string, roll: Dice): Picture {
    if (!name.startsWith("@")) return picture(name);
    const { houses, trees, village } = STYLES[g.style];
    const bells = ["church", "mission", "onion", "stave"];
    const lists: Record<string, readonly string[]> = {
      "@house": houses,
      "@tree": trees,
      // Never what a town of the game has in its middle.
      "@heart": [village.some((v) => bells.includes(v)) ? "chapel" : "well"],
      "@beast": g.deck.beast,
      "@game": g.deck.game,
    };
    return picture(roll.pick(lists[name]));
  }

  private stand(
    b: Bundle,
    g: Glade,
    piece: Put,
    p: Picture,
    x: number,
    y: number,
    seed: number,
    follows = false,
  ): boolean {
    const { land } = this.at;
    const [w, d] = p.plot;
    const roam = piece.roam ?? 0;
    const foot: Rect = { x: x - w / 2, y: y - d, w, h: d };
    if (!follows) {
      // All the ground it may ever walk on, or all of its roof.
      const around: Rect = {
        x: foot.x - roam * ROAM,
        y: foot.y - roam * ROAM * 0.5 - (roam > 0 ? 0 : Math.min(p.rise, 7)),
        w: w + 2 * roam * ROAM,
        h: d + roam * ROAM + (roam > 0 ? 0 : Math.min(p.rise, 7)),
      };
      if (piece.wet ? !this.afloat(around) : !solid(land, around)) return false;
      // Nobody lives on nobody's land.
      if (isHouse(p) && !this.held(foot)) return false;
      // Beasts may graze together, houses may not touch.
      if (!this.clear(grown(around, 2), g)) return false;
      if (roam === 0) {
        for (const t of b.things) {
          if (t.roam) continue;
          const [tw, td] = t.picture.plot;
          const other = { x: t.x - tw / 2, y: t.y - td, w: tw, h: td };
          const high = Math.min(t.picture.rise, 7);
          other.y -= high;
          other.h += high;
          if (overlap(grown(around, 1), other)) return false;
        }
      }
      b.claims.push({ ...around, held: Held.Wild, bundle: b });
    }
    b.things.push({
      picture: p,
      x,
      y,
      seed,
      style: g.style,
      least: piece.least ?? 3,
      afloat: 0,
      state: State.Well,
      born: 0,
      gone: 0,
      wild: true,
      roam,
      rare: piece.rare === true,
      boat: piece.wet === true,
    });
    if (piece.yard) {
      const { yard } = STYLES[g.style];
      b.patches.push(this.patch(g, Ground.Yard, yard, grown(foot, 5)));
    }
    return true;
  }

  /**
   * Nobody holds any of it but the glade itself, from before; or, if that is
   * all it asks for, nobody who builds, or builds more than a road.
   */
  private clear(
    r: Rect,
    { bundle }: Glade,
    among = false,
    road = false,
  ): boolean {
    return this.at.claims
      .hits(r)
      .every(
        (c) =>
          c.bundle === bundle ||
          (among && c.held === Held.Wild) ||
          (road && c.held === Held.Street),
      );
  }

  /** Some country has all of it. */
  private held(r: Rect): boolean {
    for (let y = Math.floor(r.y / PX); y * PX < r.y + r.h; y++) {
      for (let x = Math.floor(r.x / PX); x * PX < r.x + r.w; x++) {
        if (this.at.land.ownerAt(x, y) === 0) return false;
      }
    }
    return true;
  }

  private afloat(r: Rect): boolean {
    const { land } = this.at;
    for (let y = Math.floor(r.y / PX); y * PX < r.y + r.h; y++) {
      for (let x = Math.floor(r.x / PX); x * PX < r.x + r.w; x++) {
        if (x < 0 || y < 0 || x >= this.mapW || y >= this.mapH) return false;
        if (land.isLand(x, y)) return false;
      }
    }
    return true;
  }
}
