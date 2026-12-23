import type { BattleMoment, BombMoment, Chronicle, Moment } from "../Chronicle";
import { LAND_COLS, LAND_ROWS, readStep } from "../LandLog";
import { CAMERA, FILM } from "./FilmTimes";

/**
 * What the film of a game shows and when, decided from its chronicle before
 * anything is drawn: how fast time runs, which great moments fall on which
 * bar of the music, where the camera goes. No picture and no word here.
 */

export interface FilmFacts {
  /** The player, 0 for none. */
  me: number;
  mapW: number;
  mapH: number;
  /** Tiles of land there are to hold. */
  land: number;
  /** For whoever asked for less motion: the camera stays on the world. */
  still?: boolean;
}

/** A great moment, on a bar of the music, told in words. */
export interface Star {
  at: number;
  moment: Moment;
  /** It is about the player. */
  mine: boolean;
  weight: number;
  /** Where, in cells of the land log. */
  x: number;
  y: number;
  /** The camera goes there. */
  close: boolean;
}

export interface FilmScript {
  clock: FilmClock;
  stars: Star[];
  /** Every bomb and when it falls. */
  bombs: {
    at: number;
    moment: BombMoment;
    mine: boolean;
    x: number;
    y: number;
  }[];
  /** Every battle worth a few sparks, from when to when. */
  battles: {
    from: number;
    to: number;
    moment: BattleMoment;
    x: number;
    y: number;
    power: number;
  }[];
  /** Where the film opens, or null: the whole world. */
  home: { x: number; y: number } | null;
  camera: { from: number; to: number; x: number; y: number }[];
  /** The map's size, tiles. */
  map: { w: number; h: number };
}

/** Film time against the game's: exact on the bars, eased by what goes on. */
export class FilmClock {
  /** Rising, both. */
  constructor(
    private readonly seconds: readonly number[],
    private readonly ticks: readonly number[],
  ) {}

  tickAt(second: number): number {
    return between(this.seconds, this.ticks, second);
  }

  at(tick: number): number {
    return between(this.ticks, this.seconds, tick);
  }
}

function between(
  xs: readonly number[],
  ys: readonly number[],
  x: number,
): number {
  const last = xs.length - 1;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[last]) return ys[last];
  let lo = 0;
  let hi = last;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid;
    else hi = mid;
  }
  const wide = xs[hi] - xs[lo];
  if (wide <= 0) return ys[hi];
  return ys[lo] + ((ys[hi] - ys[lo]) * (x - xs[lo])) / wide;
}

/** The most land each country ever had, as a part of the world's. */
export function peaks(
  chronicle: Chronicle,
  cells: number,
): Map<number, number> {
  const now = new Uint16Array(LAND_COLS * LAND_ROWS);
  const has = new Map<number, number>();
  const most = new Map<number, number>();
  for (const { bytes } of chronicle.land.steps) {
    readStep(bytes, now.length, (from, to, owner) => {
      for (let c = from; c < to; c++) {
        const old = now[c];
        if (old === owner) continue;
        now[c] = owner;
        if (old !== 0) has.set(old, has.get(old)! - 1);
        if (owner !== 0) has.set(owner, (has.get(owner) ?? 0) + 1);
      }
    });
    for (const [id, n] of has) {
      const share = n / cells;
      if (share > (most.get(id) ?? 0)) most.set(id, share);
    }
  }
  return most;
}

/** How much goes on: half the time that passes, half the land that changes. */
function pace(chronicle: Chronicle): { ticks: number[]; done: number[] } {
  const from = chronicle.since;
  const span = Math.max(1, chronicle.until - from);
  const ticks = [from];
  const much = [0];
  for (const { tick, bytes } of chronicle.land.steps) {
    if (tick <= ticks[ticks.length - 1] || tick > chronicle.until) continue;
    ticks.push(tick);
    much.push(Math.sqrt(bytes.length));
  }
  if (ticks[ticks.length - 1] < chronicle.until) {
    ticks.push(chronicle.until);
    much.push(0);
  }
  const all = much.reduce((a, b) => a + b, 0) || 1;
  const done = [0];
  for (let i = 1; i < ticks.length; i++) {
    const time = (ticks[i] - ticks[i - 1]) / span;
    done.push(done[i - 1] + 0.55 * time + (0.45 * much[i]) / all);
  }
  const end = done[done.length - 1] || 1;
  return { ticks, done: done.map((d) => d / end) };
}

interface Candidate extends Omit<Star, "at" | "close"> {
  tick: number;
}

/** What could be told, and how much it matters. */
export function candidates(
  chronicle: Chronicle,
  facts: FilmFacts,
): Candidate[] {
  const { me } = facts;
  const cell = {
    x: LAND_COLS / facts.mapW,
    y: LAND_ROWS / facts.mapH,
  };
  const most = peaks(chronicle, facts.land * cell.x * cell.y);
  const list: Candidate[] = [];
  let firstBomb = true;
  let lastBomb: { t: number; kind: string } | null = null;
  const about = (...ids: number[]) => me !== 0 && ids.includes(me);
  const tell = (
    moment: Moment & { x: number; y: number },
    tick: number,
    weight: number,
    mine: boolean,
  ) =>
    list.push({
      moment,
      tick,
      weight,
      mine,
      x: moment.x * cell.x,
      y: moment.y * cell.y,
    });
  for (const m of chronicle.moments) {
    switch (m.k) {
      case "battle": {
        if (m.named === null) break;
        const mine = about(m.attacker, m.defender);
        const great = 2 + Math.min(3, m.weight / 2) + (mine ? 2.5 : 0);
        tell(m, m.named, great, mine);
        break;
      }
      case "bomb": {
        const mine = about(m.by, ...m.on);
        // A salvo is told once.
        const again =
          lastBomb !== null &&
          lastBomb.kind === m.kind &&
          m.t - lastBomb.t < 150;
        lastBomb = { t: m.t, kind: m.kind };
        if (again) break;
        // The first atom bomb of a game is seen from close.
        const power = { atom: firstBomb ? 4.2 : 0.6, hydrogen: 4, mirv: 6 }[
          m.kind
        ];
        firstBomb = false;
        tell(m, m.t, power + (mine ? 1.8 : 0), mine);
        break;
      }
      case "landing": {
        const mine = about(m.by, m.on);
        tell(m, m.t, 2.2 + (mine ? 2.3 : 0), mine);
        break;
      }
      case "fall": {
        const peak = most.get(m.who) ?? 0;
        const mine = about(m.who, m.by);
        if (m.who === me && me !== 0) tell(m, m.t, 8, true);
        else if (peak >= 0.01 || mine) {
          tell(m, m.t, 1 + Math.min(2.5, peak * 25) + (mine ? 1.5 : 0), mine);
        }
        break;
      }
    }
  }
  return list.sort((a, b) => a.tick - b.tick);
}

/** What a bar away from its natural time costs a moment. */
const DRIFT = 0.35;
/** Time never runs slower between two bars than this part of its usual pace. */
const SLOWEST = 0.1;
const MOST_CANDIDATES = 90;

/**
 * Puts the best of them on the bars, in the order they came: the sum of what
 * they weigh, less what it costs to bend time to have them there.
 */
export function onTheBars(
  all: readonly Candidate[],
  natural: (tick: number) => number,
  span: number,
): { star: Candidate; at: number }[] {
  let list = [...all];
  if (list.length > MOST_CANDIDATES) {
    const least = list.map((c) => c.weight).sort((a, b) => b - a)[
      MOST_CANDIDATES - 1
    ];
    list = list.filter((c) => c.weight >= least).slice(0, MOST_CANDIDATES);
  }
  const bars = Math.round((FILM.last - FILM.first) / FILM.bar) + 1;
  const least = (span / (bars + 1)) * SLOWEST;
  // best[i][b]: the best sum with candidate i on bar b, and what came before.
  const best = list.map(() => new Array<number>(bars).fill(-Infinity));
  const from = list.map(() =>
    new Array<[number, number] | null>(bars).fill(null),
  );
  let top: [number, number] | null = null;
  for (let i = 0; i < list.length; i++) {
    const { tick, weight } = list[i];
    for (let b = 0; b < bars; b++) {
      const at = FILM.first + b * FILM.bar;
      const own = weight - (DRIFT * Math.abs(at - natural(tick))) / FILM.bar;
      let before = 0;
      for (let j = 0; j < i; j++) {
        for (let c = 0; c < b; c++) {
          if (best[j][c] <= before) continue;
          if (tick - list[j].tick < least * (b - c)) continue;
          before = best[j][c];
          from[i][b] = [j, c];
        }
      }
      best[i][b] = own + before;
      if (top === null || best[i][b] > best[top[0]][top[1]]) top = [i, b];
    }
  }
  const found: { star: Candidate; at: number }[] = [];
  for (let at = top; at !== null; at = from[at[0]][at[1]]) {
    const [i, b] = at;
    if (best[i][b] <= 0) break;
    found.push({ star: list[i], at: FILM.first + b * FILM.bar });
  }
  return found.reverse();
}

/** Whether there is a fire to see from close, and to photograph: a fall or a
 *  landing is land that changes colour. */
export function burns(m: Moment): boolean {
  return m.k === "battle" || m.k === "bomb";
}

/** How many times the camera leaves the world, at most. */
const MOST_CLOSE = 4;
const CLOSE_WEIGHT = 3.6;

export function writeScript(
  chronicle: Chronicle,
  facts: FilmFacts,
): FilmScript {
  const { since, until } = chronicle;
  const span = Math.max(1, until - since);
  const { ticks, done } = pace(chronicle);
  const length = FILM.chord - FILM.opens;
  const natural = (tick: number) =>
    FILM.opens + length * between(ticks, done, tick);
  const placed = onTheBars(candidates(chronicle, facts), natural, span);

  // Between two bars, time runs as what goes on asks.
  const marks = [
    { s: FILM.opens, t: since },
    ...placed.map(({ star, at }) => ({ s: at, t: star.tick })),
    { s: FILM.chord, t: until },
  ];
  const seconds: number[] = [];
  const clock: number[] = [];
  for (let i = 0; i + 1 < marks.length; i++) {
    const [a, b] = [marks[i], marks[i + 1]];
    const [from, to] = [between(ticks, done, a.t), between(ticks, done, b.t)];
    seconds.push(a.s);
    clock.push(a.t);
    for (let k = 0; k < ticks.length; k++) {
      if (ticks[k] <= a.t || ticks[k] >= b.t || to <= from) continue;
      seconds.push(a.s + ((b.s - a.s) * (done[k] - from)) / (to - from));
      clock.push(ticks[k]);
    }
  }
  seconds.push(FILM.chord);
  clock.push(until);
  const film = new FilmClock(seconds, clock);

  const stars: Star[] = placed.map(({ star, at }) => ({
    ...star,
    at,
    close: false,
  }));
  // The camera goes to the greatest, never twice in a row, nor right after
  // the opening, that is close already.
  const home = facts.still === true ? null : homeOf(chronicle, facts.me);
  const early = home === null ? 0 : FILM.first + FILM.bar;
  // The first atom bomb of a game before any other: from afar it is a dot.
  const first = chronicle.moments.find((m) => m.k === "bomb");
  const rank = (s: Star) =>
    s.weight + (s.moment === first && first?.kind === "atom" ? 9 : 0);
  const byWeight = stars
    .filter((s) => s.at >= early && burns(s.moment))
    .filter((s) => s.weight >= CLOSE_WEIGHT)
    .sort((a, b) => rank(b) - rank(a));
  for (const star of byWeight) {
    const close = stars.filter((s) => s.close);
    if (close.length === MOST_CLOSE || facts.still === true) break;
    if (close.some((s) => Math.abs(s.at - star.at) < 2 * FILM.bar)) continue;
    star.close = true;
  }

  const cell = { x: LAND_COLS / facts.mapW, y: LAND_ROWS / facts.mapH };
  const bombs: FilmScript["bombs"] = [];
  const battles: FilmScript["battles"] = [];
  for (const m of chronicle.moments) {
    if (m.k === "bomb") {
      const star = stars.find((s) => s.moment === m);
      bombs.push({
        at: star?.at ?? film.at(m.t),
        moment: m,
        mine: facts.me !== 0 && (m.by === facts.me || m.on.includes(facts.me)),
        x: m.x * cell.x,
        y: m.y * cell.y,
      });
    } else if (m.k === "battle") {
      battles.push({
        from: film.at(m.t),
        to: Math.max(film.at(m.end), film.at(m.t) + 0.5),
        moment: m,
        x: m.x * cell.x,
        y: m.y * cell.y,
        power: Math.min(1, m.weight / 3),
      });
    }
  }
  return {
    clock: film,
    stars,
    bombs,
    battles,
    home,
    map: { w: facts.mapW, h: facts.mapH },
    camera: stars
      .filter((s) => s.close)
      .map((s) => ({
        from: s.at - CAMERA.goes,
        to: s.at + CAMERA.stays + CAMERA.returns,
        x: s.x,
        y: s.y,
      })),
  };
}

/** The middle of the first land the player had. */
function homeOf(
  chronicle: Chronicle,
  me: number,
): { x: number; y: number } | null {
  if (me === 0) return null;
  for (const { bytes } of chronicle.land.steps) {
    let [n, x, y] = [0, 0, 0];
    readStep(bytes, LAND_COLS * LAND_ROWS, (from, to, owner) => {
      if (owner !== me) return;
      for (let c = from; c < to; c++) {
        n++;
        x += c % LAND_COLS;
        y += Math.floor(c / LAND_COLS);
      }
    });
    if (n > 0) return { x: x / n, y: y / n };
  }
  return null;
}
