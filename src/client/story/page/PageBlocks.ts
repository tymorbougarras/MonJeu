import type { FlagPixels } from "../../sovnation/FinalePainter";
import {
  bareness,
  type Block,
  type Font,
  type PageSheet,
  type Setting,
} from "./PageSheet";
import type { FrontPage, PageStory } from "./PageText";

/** What the three pages are made of: stories, figures, the world as it
 *  stands. Each page gives its own letters and colours. */

export interface PageArt {
  /** The photograph, of so many of its own pixels; words will cover it from
   *  `clear` of its height down. */
  shoot: (w: number, h: number, clear?: number) => Shot;
  flags: ReadonlyMap<number, FlagPixels>;
  /** The colour of each country, #rrggbb. */
  colors: ReadonlyMap<number, string>;
  /** The player, 0 for none. */
  me: number;
}

/** A picture of the map, each of its pixels `SHOT` by `SHOT` on the page, and
 *  what is under each of them. */
export interface Shot {
  canvas: HTMLCanvasElement;
  sea: Uint8Array;
  owner: Uint16Array;
  /** What stands over the map there (the film's OVER), 0 for nothing. */
  over: Uint8Array;
  /** The place it is about, in its own pixels. */
  mark: { x: number; y: number } | null;
  /** The whole world, its countries a few pixels wide. */
  isWhole: boolean;
}

export const SHOT = 2;

export function lay(
  { pen }: PageSheet,
  { canvas }: Shot,
  x: number,
  y: number,
): void {
  pen.imageSmoothingEnabled = false;
  pen.drawImage(canvas, x, y, canvas.width * SHOT, canvas.height * SHOT);
}

/** A ring around the place, in the picture's own pixels. */
export function ring(
  sheet: PageSheet,
  { mark }: Shot,
  x: number,
  y: number,
  color: string,
  edge: string,
): void {
  if (mark === null) return;
  const R = 15;
  const dot = (dx: number, dy: number, c: string) =>
    sheet.rule(
      x + (Math.round(mark.x) + dx) * SHOT,
      y + (Math.round(mark.y) + dy) * SHOT,
      SHOT,
      SHOT,
      c,
    );
  for (const [far, near, c] of [
    [R + 2.5, R - 1.5, edge],
    [R + 1.5, R - 0.5, color],
  ] as const) {
    for (let dy = -R - 3; dy <= R + 3; dy++) {
      for (let dx = -R - 3; dx <= R + 3; dx++) {
        const d = Math.hypot(dx, dy);
        if (d < far && d >= near) dot(dx, dy, c);
      }
    }
  }
}

function flag(
  { pen }: PageSheet,
  art: PageArt,
  id: number,
  x: number,
  y: number,
  w: number,
  h: number,
  edge: string,
): void {
  const pixels = art.flags.get(id);
  if (pixels === undefined) {
    // A country without a flag has its colour.
    pen.fillStyle = art.colors.get(id) ?? edge;
    pen.fillRect(x, y, w, h);
  } else {
    const c = document.createElement("canvas");
    c.width = pixels.w;
    c.height = pixels.h;
    c.getContext("2d")!.putImageData(
      new ImageData(new Uint8ClampedArray(pixels.data), pixels.w, pixels.h),
      0,
      0,
    );
    pen.imageSmoothingEnabled = true;
    pen.drawImage(c, x, y, w, h);
  }
  pen.strokeStyle = edge;
  pen.lineWidth = 1;
  pen.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

export interface Type {
  title: Font;
  body: Font;
  label: Font;
  figure: Font;
  ink: string;
  sub: string;
  accent: string;
  /** Titles and lines against the body's size. */
  big: number;
  leading: number;
  /** The label over a story; none in the old paper. */
  labels: boolean;
}

function story(sheet: PageSheet, s: PageStory, t: Type): Block {
  const set = (px: number, w: number) => ({
    title: sheet.wrap(s.title, t.title, px * t.big, w),
    body: sheet.wrap(s.text, t.body, px, w),
    over: t.labels ? px * 1.35 : 0,
  });
  const high = (px: number) => px * t.big * 1.08;
  return {
    height(px, w) {
      const { title, body, over } = set(px, w);
      return (
        over +
        title.length * high(px) +
        px * 0.35 +
        body.length * px * t.leading
      );
    },
    draw(px, x, y, w) {
      const { title, body, over } = set(px, w);
      if (t.labels) {
        sheet.text(s.label, x, y + px * 0.72, t.label, px * 0.72, {
          color: t.accent,
        });
      }
      y += over;
      for (const line of title) {
        sheet.text(line, x, y + px * t.big * 0.86, t.title, px * t.big, {
          color: s.mine && !t.labels ? t.accent : t.ink,
        });
        y += high(px);
      }
      y += px * 0.35;
      for (const line of body) {
        sheet.text(line, x, y + px * 0.85, t.body, px, { color: t.ink });
        y += px * t.leading;
      }
    },
  };
}

function heading(
  sheet: PageSheet,
  text: string,
  t: Type,
  px: number,
  x: number,
  y: number,
  w: number,
): void {
  const [font, most] = t.labels ? [t.label, px * 0.72] : [t.title, px * t.big];
  const { px: size, lines } = sheet.fit(text, font, w, {
    from: most,
    to: most * 0.6,
    lines: 1,
  });
  sheet.text(
    lines[0],
    x,
    y + (t.labels ? px * 0.72 : most * 0.86),
    font,
    size,
    {
      color: t.labels ? t.accent : t.ink,
    },
  );
}

/** "2,1 millions", then what of: a line each. */
function figures(sheet: PageSheet, page: FrontPage, t: Type): Block | null {
  if (page.figures.length === 0) return null;
  const head = (px: number) => (t.labels ? px * 1.5 : px * t.big * 1.35);
  const row = (px: number) => px * 1.62;
  return {
    height: (px) => head(px) + page.figures.length * row(px),
    draw(px, x, y, w) {
      heading(sheet, page.figuresTitle, t, px, x, y, w);
      y += head(px);
      for (const f of page.figures) {
        const foot = y + px * 1.08;
        const big = px * 1.16;
        sheet.text(f.value, x, foot, t.figure, big, { color: t.accent });
        const at = x + sheet.width(f.value, t.figure, big) + px * 0.45;
        const { px: small, lines } = sheet.fit(f.label, t.body, x + w - at, {
          from: px * 0.92,
          to: px * 0.6,
          lines: 1,
        });
        sheet.text(lines[0], at, foot, t.body, small, { color: t.ink });
        y += row(px);
      }
    },
  };
}

/** Who holds what, a bar each. */
function world(
  sheet: PageSheet,
  page: FrontPage,
  art: PageArt,
  t: Type,
  track: string,
): Block | null {
  if (page.world.length === 0) return null;
  const head = (px: number) => (t.labels ? px * 1.5 : px * t.big * 1.35);
  const row = (px: number) => px * 2.2;
  const most = Math.max(...page.world.map((c) => c.share), 0.001);
  return {
    height: (px) => head(px) + page.world.length * row(px),
    draw(px, x, y, w) {
      heading(sheet, page.worldTitle, t, px, x, y, w);
      y += head(px);
      for (const c of page.world) {
        const foot = y + px * 0.95;
        const [fw, fh] = [px * 1.35, px * 0.9];
        flag(sheet, art, c.id, x, foot - fh * 0.92, fw, fh, t.ink);
        const at = x + fw + px * 0.45;
        const said = sheet.width(c.said, t.figure, px);
        const name = `${c.rank}. ${c.name}`;
        const { px: small, lines } = sheet.fit(
          name,
          c.mine ? { ...t.body, weight: 700 } : t.body,
          x + w - at - said - px * 0.4,
          { from: px * 0.94, to: px * 0.66, lines: 1 },
        );
        sheet.text(
          lines[0],
          at,
          foot,
          c.mine ? { ...t.body, weight: 700 } : t.body,
          small,
          { color: c.mine ? t.accent : t.ink },
        );
        sheet.text(c.said, x + w, foot, t.figure, px, {
          color: c.mine ? t.accent : t.ink,
          align: "right",
        });
        const bar = foot + px * 0.34;
        sheet.rule(x, bar, w, px * 0.3, track);
        sheet.rule(
          x,
          bar,
          Math.max(3, (w * c.share) / most),
          px * 0.3,
          c.mine ? t.accent : (art.colors.get(c.id) ?? t.sub),
        );
        y += row(px);
      }
    },
  };
}

/** The figures side by side, as wide as the page: how tall it is, and how it
 *  is drawn. */
export interface StripLook {
  high: number;
  back?: string;
  /** The line over each. */
  top?: string;
  /** The line between two. */
  between?: string;
  gap: number;
  pad: number;
  value: Font;
  valueColor: string;
  label: Font;
  labelColor: string;
  big: number;
  small: number;
  center?: boolean;
}

export function strip(
  sheet: PageSheet,
  { figures: all }: FrontPage,
  x: number,
  y: number,
  wide: number,
  look: StripLook,
): void {
  const { gap, pad, high } = look;
  const w = (wide - (all.length - 1) * gap) / all.length;
  // All of a size: the largest at which the longest has its room.
  const size = (texts: string[], font: Font, from: number, to: number) =>
    Math.min(
      ...texts.map(
        (s) =>
          sheet.fit(s, font, (w - 2 * pad) * 0.94, { from, to, lines: 1 }).px,
      ),
    );
  const big = size(
    all.map((f) => f.value),
    look.value,
    look.big,
    22,
  );
  const small = size(
    all.map((f) => f.label),
    look.label,
    look.small,
    14,
  );
  const rest = high - big * 0.74 - small * 1.45;
  for (const [i, f] of all.entries()) {
    const at = x + i * (w + gap);
    if (look.back !== undefined) sheet.rule(at, y, w, high, look.back);
    if (look.top !== undefined) sheet.rule(at, y, w, 3, look.top);
    if (look.between !== undefined && i > 0) {
      sheet.rule(at - gap / 2 - 1, y + 14, 2, high - 28, look.between);
    }
    const align = look.center === true ? "center" : "left";
    const from = look.center === true ? at + w / 2 : at + pad;
    const foot = y + rest / 2 + big * 0.74;
    sheet.text(f.value, from, foot, look.value, big, {
      color: look.valueColor,
      align,
    });
    sheet.text(f.label, from, foot + small * 1.4, look.label, small, {
      color: look.labelColor,
      align,
    });
  }
}

/** Every way to set them in columns, the stories in their order. The figures
 *  are at the foot of a column, or not there: a strip as wide as the page. */
function ways(
  stories: readonly Block[],
  numbers: Block | null,
  lands: Block | null,
): { sets: Block[][]; hasStrip: boolean }[] {
  const all: { sets: Block[][]; hasStrip: boolean }[] = [];
  const add = (hasStrip: boolean, ...sets: Block[][]) =>
    all.push({
      sets: [...sets, lands === null ? [] : [lands]].filter(
        (set) => set.length > 0,
      ),
      hasStrip,
    });
  const strip = numbers !== null;
  for (let n = 0; n <= stories.length; n++) {
    const [left, right] = [stories.slice(0, n), stories.slice(n)];
    add(strip, left, right);
    if (numbers !== null) add(false, left, [...right, numbers]);
  }
  return all;
}

/** What goes in the columns, for them to end at about the same height. */
export function plan(
  sheet: PageSheet,
  page: FrontPage,
  art: PageArt,
  t: Type,
  track: string,
  width: number,
  setting: Setting,
): { sets: Block[][]; hasStrip: boolean } {
  const all = ways(
    page.stories.map((s) => story(sheet, s, t)),
    figures(sheet, page, t),
    world(sheet, page, art, t, track),
  );
  let best = all[0];
  let least = Infinity;
  for (const way of all) {
    const bare = bareness(way.sets, width, setting);
    if (bare >= least) continue;
    least = bare;
    best = way;
  }
  return best;
}

/** The picture's height: what the rest leaves, whole pixels. */
export function pictureHeight(
  left: number,
  { least, most }: { least: number; most: number },
): number {
  return Math.round(Math.max(least, Math.min(most, left)) / SHOT) * SHOT;
}

/** Always the same grain for the same page. */
export function* grains(seed: number): Generator<number, never> {
  let n = seed;
  for (;;) {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
    yield n / 0x7fffffff;
  }
}

export const rgbOf = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
};
