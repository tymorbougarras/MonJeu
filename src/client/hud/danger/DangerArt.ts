/**
 * DangerArt — the edge of the screen when something comes at us, painted cell
 * by cell. One drawing per danger, told apart by its shape and its movement
 * before its colour: chevrons march in for an army, waves roll in for a
 * landing, bombs drop for a strike, canopies drift down for a drop, hazard
 * stripes and a trefoil for the bomb, a chain for a blockade, a crack for a
 * betrayal. Each is thickest on the side it comes from.
 *
 * Pure: a buffer of cells, a danger and a time in; no DOM.
 */

export type DangerKind =
  | "attack"
  | "landing"
  | "strike"
  | "airborne"
  | "nuke"
  | "mirv"
  | "fleet"
  | "betrayal";

export type Rgb8 = readonly [number, number, number];

export interface Danger {
  kind: DangerKind;
  /** The colour of the country behind it. */
  color: Rgb8;
  /** Cells along the edge, clockwise from the top left corner. */
  at: number;
}

/** Seconds each stays on screen. */
export const LASTS: Readonly<Record<DangerKind, number>> = {
  attack: 3.4,
  landing: 4.6,
  strike: 4,
  airborne: 5,
  nuke: 5.5,
  mirv: 6.5,
  fleet: 4,
  betrayal: 4,
};

/** Cells it reaches into the screen, where it comes from. */
const REACH: Readonly<Record<DangerKind, number>> = {
  attack: 19,
  landing: 17,
  strike: 26,
  airborne: 12,
  nuke: 13,
  mirv: 16,
  fleet: 13,
  betrayal: 17,
};
/** ...and all around, so that no side stays silent. */
const LEAST = 2;

/** The panels along the top of the screen hide this many cells there. */
const PANELS = 20;

/** Share of the way round at which it is still at its thickest, and at which
 *  nothing but the least is left. */
const FULL_TO = 0.07;
const GONE_AT = 0.3;

const INK: Rgb8 = [22, 14, 30];
const CREAM: Rgb8 = [255, 246, 224];

export interface Canvas8 {
  /** 0xAABBGGRR, row after row. */
  cells: Uint32Array;
  width: number;
  height: number;
}

function pack([r, g, b]: Rgb8, a = 255): number {
  return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function mix(a: Rgb8, b: Rgb8, t: number): Rgb8 {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

const mod = (a: number, n: number) => ((a % n) + n) % n;
const ease = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

function dice(a: number, b = 0): number {
  const h = Math.imul(a + 1, 374761393) ^ Math.imul(b + 7, 668265263);
  const m = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((m ^ (m >>> 16)) >>> 0) / 4294967296;
}

/** 4x4 ordered dither, 0..1 (exclusive). */
function bayer(x: number, y: number): number {
  const a = (x ^ y) & 3;
  const b = y & 3;
  const v = ((a & 1) << 3) | ((b & 1) << 2) | ((a >> 1) << 1) | (b >> 1);
  return (v + 0.5) / 16;
}

// ------------------------------------------------------------------ the edge

/** Cells once round the screen. */
export function wayRound(width: number, height: number): number {
  return 2 * (width + height);
}

/** The place on the edge a line from the middle of the screen runs into. */
export function edgeToward(
  dx: number,
  dy: number,
  width: number,
  height: number,
): number {
  if (dx === 0 && dy === 0) return width / 2;
  const k = Math.min(
    dx === 0 ? Infinity : width / 2 / Math.abs(dx),
    dy === 0 ? Infinity : height / 2 / Math.abs(dy),
  );
  const x = Math.min(width, Math.max(0, width / 2 + dx * k));
  const y = Math.min(height, Math.max(0, height / 2 + dy * k));
  if (y <= 0.001) return x;
  if (x >= width - 0.001) return width + y;
  if (y >= height - 0.001) return width + height + (width - x);
  return 2 * width + height + (height - y);
}

/** Where `along` cells round the edge and `deep` cells inward is. */
export function edgePoint(
  along: number,
  deep: number,
  width: number,
  height: number,
): { x: number; y: number } {
  const s = mod(along, wayRound(width, height));
  if (s < width) return { x: s, y: deep };
  if (s < width + height) return { x: width - 1 - deep, y: s - width };
  if (s < 2 * width + height) {
    return { x: 2 * width + height - 1 - s, y: height - 1 - deep };
  }
  return { x: deep, y: wayRound(width, height) - 1 - s };
}

/** How far apart two places on the edge are, the short way: signed cells. */
function apart(s: number, at: number, round: number): number {
  const d = mod(s - at + round / 2, round) - round / 2;
  return d;
}

/** 1 on the side it comes from, 0 far round. */
export function nearness(s: number, at: number, round: number): number {
  const share = Math.abs(apart(s, at, round)) / round;
  return 1 - ease((share - FULL_TO) / (GONE_AT - FULL_TO));
}

// ------------------------------------------------------------- the looks

/** What a look needs to know of one cell. */
interface Cell {
  /** Along the edge from the middle of the danger, cells. */
  s: number;
  /** Inward, cells. */
  y: number;
  /** How deep it goes here and now, cells. */
  deep: number;
  t: number;
  /** For the grain, screen cells. */
  bx: number;
  by: number;
  color: Rgb8;
}

type Look = (c: Cell) => number;

/** A dark veil behind the drawing, breaking up inward. */
function veil(c: Cell, tint: Rgb8, more = 3): number {
  const left = 1 - c.y / (c.deep + more);
  if (left <= 0) return 0;
  return left * 1.25 > bayer(c.bx, c.by) ? pack(tint, 150) : 0;
}

const ORANGE: Rgb8 = [255, 138, 40];

/** An army: hot chevrons marching in over its country's colour. */
const attack: Look = (c) => {
  const ragged = c.deep - 2 * dice(Math.round(c.s), 3);
  if (c.y > ragged) return veil(c, INK);
  const col = mod(Math.round(c.s) + 7, 15) - 7;
  const v = mod(c.y + Math.abs(col) * 0.9 - Math.floor(c.t * 12), 12);
  if (Math.abs(col) < 7 && c.deep > 6) {
    if (v < 1) return pack(CREAM);
    if (v < 4) return pack(ORANGE);
    if (v < 5 || v > 11) return pack(INK);
  }
  const cloth = mix(c.color, INK, 0.25 + 0.3 * (c.y / Math.max(1, c.deep)));
  const holes = c.y / Math.max(1, c.deep) > 0.35 + bayer(c.bx, c.by) * 0.8;
  return pack(cloth, holes ? 120 : 235);
};

const SEA: readonly Rgb8[] = [
  [20, 44, 82],
  [34, 78, 122],
  [74, 138, 178],
];

/** A landing: the sea itself comes in, wave after wave, foam at its front. */
const landing: Look = (c) => {
  const swell =
    0.72 +
    0.28 * Math.sin(c.t * 3.4 - Math.abs(c.s) * 0.045) +
    0.1 * Math.sin(c.s * 0.31 + c.t * 2.1);
  const front = c.deep * swell + 1.2 * Math.sin(c.s * 0.52 - c.t * 3);
  const behind = front - c.y;
  if (behind < 0) return 0;
  if (behind < 1.6) return pack(CREAM);
  const lace = dice(Math.floor(c.s / 2), Math.floor((c.y - front) / 2));
  if (behind < 4.5) return pack(lace > 0.45 ? [226, 240, 246] : SEA[2]);
  // Older crests running in behind it.
  const crest = mod(behind + Math.sin(c.s * 0.27) * 1.4, 7);
  if (crest < 1 && lace > 0.35) return pack([168, 206, 226]);
  return pack(SEA[behind < 8 ? 1 : 0], 235);
};

const AMBER: Rgb8 = [255, 176, 46];
const FIRE: readonly Rgb8[] = [
  [255, 244, 200],
  [255, 200, 70],
  [240, 110, 34],
  [150, 38, 34],
];

/** A strike: bombs coming down one after the other, each ends in a blast. */
const strike: Look = (c) => {
  const lane = Math.floor((c.s + 8) / 17);
  const col = Math.round(mod(c.s + 8, 17)) - 8;
  const off = Math.abs(col);
  const cycle = c.t * 0.95 + dice(lane, 11);
  const step = Math.floor(cycle);
  const f = cycle - step;
  const land = c.deep * (0.66 + 0.3 * dice(lane, step));
  if (f < 0.66) {
    const nose = land * (0.15 + (0.85 * f) / 0.66);
    const v = Math.round(nose - c.y); // 0 at the nose, up toward the tail
    if (v >= 0 && v < BOMB.length && off <= 3) {
      const what = BOMB[v][col + 3];
      if (what === "i") return pack(INK);
      if (what === "a") return pack(AMBER);
      if (what === "g") {
        return pack(col < 0 ? [206, 210, 220] : [138, 140, 156]);
      }
    }
    // Its trail, thinning out.
    if (v >= BOMB.length && off <= 1) {
      const hot = 1 - (v - BOMB.length) / 12;
      if (hot > bayer(c.bx, c.by)) return pack(FIRE[hot > 0.6 ? 1 : 2], 235);
    }
  } else if (c.deep > 6) {
    // The blast, a ragged star that eats itself.
    const k = (f - 0.66) / 0.34;
    const r = Math.hypot(col, (c.y - land) * 1.05);
    const a = Math.atan2(c.y - land, col);
    const wide = (4 + 4 * k) * (0.8 + 0.25 * Math.sin(a * 6 + lane));
    if (r < wide && r > wide * (k * 1.15 - 0.2)) {
      return pack(FIRE[Math.min(3, Math.floor(k * 3 + (r / wide) * 1.4))]);
    }
  }
  if (c.y < 2 && c.deep > 1) {
    return pack(mod(Math.floor(c.s / 5), 2) === 0 ? AMBER : INK);
  }
  return veil(c, [60, 24, 12]);
};

/** A bomb, nose first: g steel, a amber band, i ink. */
const BOMB = [
  "...i...",
  "..igi..",
  ".igggi.",
  ".igggi.",
  ".iaaai.",
  ".igggi.",
  ".igggi.",
  "..igi..",
  ".iigii.",
  ".igigi.",
  ".ii.ii.",
];

/** A drop: little of the edge, the canopies are the drawing (standing()). */
const airborne: Look = (c) => {
  if (c.y > c.deep) return 0;
  const line = mod(Math.round(c.s) + c.y + Math.floor(c.t * 5), 8);
  if (c.y < 2) return pack(line < 5 ? c.color : CREAM);
  return veil(c, INK, 0);
};

const YELLOW: Rgb8 = [255, 212, 38];
const RED: Rgb8 = [226, 42, 38];

/** The bomb: hazard stripes sliding by, a hard bright edge, a slow pulse. */
const hazard =
  (light: Rgb8): Look =>
  (c) => {
    const beat = 0.5 + 0.5 * Math.cos(c.t * 5.2);
    const deep = c.deep * (0.86 + 0.14 * beat);
    if (c.y > deep) {
      const glow = 1 - (c.y - deep) / (4 + 3 * beat);
      return glow > bayer(c.bx, c.by) ? pack(light, 130) : 0;
    }
    if (c.y > deep - 1) return pack(CREAM);
    if (c.y > deep - 2.4) return pack(INK);
    const band = mod(c.s + c.y - Math.floor(c.t * 9), 14);
    if (band < 7) return pack(band < 1 ? mix(light, CREAM, 0.6) : light);
    return pack(INK);
  };

/** A fleet at our coast: a chain drawn tight, sliding link by link. */
const fleet: Look = (c) => {
  const mid = Math.max(4, c.deep * 0.55);
  const v = c.y - mid;
  const x = mod(c.s - Math.floor(c.t * 6), 16);
  const steel = (lit: boolean): number =>
    pack(lit ? [214, 224, 232] : [128, 142, 158]);
  if (c.deep > 6) {
    // A link lying flat, then one seen from its side.
    const flat = Math.hypot(Math.max(0, Math.abs(x - 5) - 3), v);
    if (flat < 4.4 && flat > 1.5) {
      return flat > 3.5 || flat < 2.2 ? pack(INK) : steel(v < -0.5);
    }
    const side = Math.abs(v) < 1.5 && x > 8 && x < 18;
    if (side || (Math.abs(v) < 1.5 && x < 2)) return steel(v < 0);
    if (Math.abs(v) < 2.5 && (x > 8 || x < 2)) return pack(INK);
  }
  if (c.y < 2) return pack(mod(Math.floor(x / 4), 2) === 0 ? c.color : INK);
  return veil(c, [14, 26, 44]);
};

/** A betrayal: the edge cracks open from one place, in three jolts, red
 *  showing through and running along it like an ember. */
const betrayal: Look = (c) => {
  const jolt = Math.min(2, Math.floor(c.t / 0.75));
  const since = c.t - jolt * 0.75;
  const grown = 90 * (jolt + ease(since / 0.18));
  const reach = Math.abs(c.s);
  if (reach > grown) return 0;
  const ember = mod(reach - c.t * 90, 70) < 9 || since < 0.12;
  const jag = (s: number, scale: number, seed: number) => {
    const i = Math.floor(s / scale);
    const f = s / scale - i;
    return dice(i, seed) * (1 - f) + dice(i + 1, seed) * f;
  };
  const main = c.deep * (0.25 + 0.5 * jag(c.s, 7, 5));
  // Smaller cracks run inward from it.
  const vein = Math.round(c.s / 15) * 15 + 3 * (jag(c.y + c.s, 4, 9) - 0.5) * 3;
  const far =
    c.deep * (0.45 + 0.25 * jolt + 0.5 * dice(Math.round(c.s / 15), 2));
  const d = Math.min(
    Math.abs(c.y - main),
    c.y > main && c.y < far ? Math.abs(c.s - vein) + 0.4 : 99,
  );
  const wide = c.deep < 5 ? 0.6 : 0.7 + 0.35 * jolt;
  if (d < wide) return pack([36, 4, 12]);
  if (d < wide + 1.2) return pack(ember ? [255, 214, 130] : [255, 74, 52]);
  if (d < wide + 2.4) return pack([176, 18, 34]);
  if (c.y > main + 2) return 0;
  return veil(c, [78, 6, 20], 2);
};

const LOOKS: Readonly<Record<DangerKind, Look>> = {
  attack,
  landing,
  strike,
  airborne,
  nuke: hazard(YELLOW),
  mirv: hazard(RED),
  fleet,
  betrayal,
};

// ----------------------------------------------------------- what stands on it

/** A canopy from above, as on the map: c country, w white, d its shaded
 *  panels, i ink. */
const CANOPY = [
  "...iiiii...",
  "..iwwccci..",
  ".iwwwcccwi.",
  "iccwwccwwwi",
  "icccwcwwwwi",
  "icccciccddi",
  "iwwwwcwdddi",
  "iwwwccwwddi",
  ".iwcccwwdi.",
  "..icccwdi..",
  "...iiiii...",
];

/** A landing craft from above, bow down: k deck, h its hull. */
const CRAFT = [
  "..iiiii..",
  ".ihhhhhi.",
  ".ihkkkhi.",
  ".ihkmkhi.",
  ".ihmkmhi.",
  ".ihkmkhi.",
  ".ihmkmhi.",
  ".ihkkkhi.",
  ".ihccchi.",
  "..iiiii..",
];

function letters(color: Rgb8): Readonly<Record<string, number>> {
  return {
    i: pack(INK),
    c: pack(color),
    w: pack([255, 248, 234]),
    d: pack(mix(color, INK, 0.4)),
    s: pack([10, 8, 18], 110),
    m: pack(mix(color, INK, 0.35)),
    k: pack([116, 100, 84]),
    h: pack([152, 160, 168]),
  };
}

function put(o: Canvas8, x: number, y: number, cell: number): void {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= o.width || py >= o.height) return;
  o.cells[py * o.width + px] = cell;
}

function stamp(
  o: Canvas8,
  sprite: readonly string[],
  x: number,
  y: number,
  ink: Readonly<Record<string, number>>,
): void {
  const h = sprite.length;
  const w = sprite[0].length;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const cell = ink[sprite[j][i]];
      if (cell !== undefined) {
        put(o, x + i - (w - 1) / 2, y + j - (h - 1) / 2, cell);
      }
    }
  }
}

function disc(o: Canvas8, x: number, y: number, r: number, cell: number) {
  const R = Math.ceil(r);
  for (let j = -R; j <= R; j++) {
    for (let i = -R; i <= R; i++) {
      if (i * i + j * j <= r * r) put(o, x + i, y + j, cell);
    }
  }
}

/** The sign of the bomb: a disc, and three blades turned one step a beat. */
function trefoil(o: Canvas8, x: number, y: number, r: number, light: Rgb8) {
  const R = Math.ceil(r);
  for (let j = -R - 1; j <= R + 1; j++) {
    for (let i = -R - 1; i <= R + 1; i++) {
      const d = Math.hypot(i, j);
      if (d > r + 0.4) continue;
      let cell = pack(j < -Math.abs(i) * 0.4 ? mix(light, CREAM, 0.4) : light);
      if (d > r - 1) cell = pack(INK);
      else if (d < r * 0.17) cell = pack(INK);
      else if (d > r * 0.28 && d < r * 0.78) {
        const a = mod(Math.atan2(j, i) + Math.PI / 2 + Math.PI / 6, TAU / 3);
        if (a > Math.PI / 3) cell = pack(INK);
      }
      put(o, x + i, y + j, cell);
    }
  }
}
const TAU = Math.PI * 2;

/** What stands on the edge: canopies, boats, the sign of the bomb. */
function standing(o: Canvas8, danger: Danger, t: number, whole: number): void {
  const { kind, at, color } = danger;
  const { width, height } = o;
  // Clear of the panels when it comes from the top.
  const point = (along: number, deep: number) => {
    const s = mod(at + along, wayRound(width, height));
    const under = s < width && kind !== "landing" ? PANELS * whole : 0;
    return edgePoint(s, deep + under, width, height);
  };
  const ink = letters(color);
  if (kind === "airborne") {
    // They drift in from the edge, swinging, each over its own shadow.
    for (let i = 0; i < 20; i++) {
      const born = dice(i, 3) * 2;
      const f = (t - born) / 2.8;
      if (f < 0 || f > 1) continue;
      const side = i % 2 === 0 ? 1 : -1;
      const swing = Math.sin(t * 2.6 + i * 1.9) * 2;
      const along = side * (2 + (i / 20) * 92 + dice(i, 1) * 8) + swing;
      const far = 12 + 16 * dice(i, 2);
      const { x, y } = point(along, -8 + (far + 8) * Math.min(1, f * 1.15));
      const high = 7 * (1 - f) + 1;
      disc(o, x + high * 0.6, y + high, 4.4, ink.s);
      if (f < 0.94) stamp(o, CANOPY, x, y, ink);
    }
  } else if (kind === "landing") {
    for (let i = -2; i <= 2; i++) {
      const rolls = 0.72 + 0.28 * Math.sin(t * 3.4 - Math.abs(i * 26) * 0.045);
      const deep = -8 + whole * (REACH.landing * rolls + 1 + (i & 1) * 3);
      const p = point(i * 26 + (dice(i + 9, 4) - 0.5) * 9, deep);
      craft(o, p.x, p.y, at + i * 26, ink);
    }
  } else if (kind === "nuke" || kind === "mirv") {
    const beat = Math.floor((t * 5.2) / Math.PI) % 2 === 0 ? 1 : 0;
    const light = kind === "nuke" ? YELLOW : RED;
    const r = (kind === "nuke" ? 12 : 10) + beat;
    const signs = kind === "nuke" ? [0] : [-34, 0, 34];
    for (const s of signs) {
      const p = point(s, -r + whole * (REACH[kind] + r + 4));
      const x = Math.min(width - r - 2, Math.max(r + 2, p.x));
      const y = Math.min(height - r - 2, Math.max(r + 2, p.y));
      if (whole > 0.3) trefoil(o, x, y, r, light);
    }
  }
}

/** A boat with its bow turned inward from whichever edge it is on. */
function craft(
  o: Canvas8,
  x: number,
  y: number,
  along: number,
  ink: Readonly<Record<string, number>>,
): void {
  const { width, height } = o;
  const s = mod(along, wayRound(width, height));
  const side =
    s < width ? 0 : s < width + height ? 1 : s < 2 * width + height ? 2 : 3;
  const h = CRAFT.length;
  const w = CRAFT[0].length;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const cell = ink[CRAFT[j][i]];
      if (cell === undefined) continue;
      const a = i - (w - 1) / 2;
      const b = j - (h - 1) / 2;
      if (side === 0) put(o, x + a, y + b, cell);
      else if (side === 1) put(o, x - b, y + a, cell);
      else if (side === 2) put(o, x - a, y - b, cell);
      else put(o, x + b, y - a, cell);
    }
  }
}

// ----------------------------------------------------------------- all of it

/** Paints one danger `t` seconds after it began, over what is there. */
export function paintDanger(o: Canvas8, danger: Danger, t: number): void {
  const { kind, at, color } = danger;
  const { width, height, cells } = o;
  const round = wayRound(width, height);
  const lasts = LASTS[kind];
  if (t < 0 || t >= lasts) return;
  // It bursts in and draws back: it never fades.
  const whole = ease(t / 0.28) * ease((lasts - t) / 0.6);
  const look = LOOKS[kind];
  const reach = REACH[kind];
  const most = Math.min(
    reach + PANELS + 8,
    Math.floor(Math.min(width, height) / 2) - 1,
  );
  const cell: Cell = { s: 0, y: 0, deep: 0, t, bx: 0, by: 0, color };
  for (let along = 0; along < round; along++) {
    const near = nearness(along, at, round);
    cell.s = Math.round(apart(along, at, round));
    // Bombs have to be seen falling, below the panels.
    const more = kind === "strike" && along < width ? PANELS : 0;
    cell.deep = whole * (LEAST + (reach + more - LEAST) * near);
    const to = Math.min(most, Math.ceil(cell.deep) + 8);
    // Sides meet at the corners along the diagonal.
    const side =
      along < width
        ? Math.min(along, width - 1 - along)
        : along < width + height
          ? Math.min(along - width, width + height - 1 - along)
          : along < 2 * width + height
            ? Math.min(along - width - height, 2 * width + height - 1 - along)
            : Math.min(along - 2 * width - height, round - 1 - along);
    for (let y = 0; y < to && y <= side; y++) {
      const p = edgePoint(along, y, width, height);
      cell.y = y;
      cell.bx = p.x;
      cell.by = p.y;
      const c = look(cell);
      if (c !== 0) cells[p.y * width + p.x] = c;
    }
  }
  standing(o, danger, t, whole);
}
