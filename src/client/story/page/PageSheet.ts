/**
 * The compositor's tools: letters that fit a width, paragraphs, columns whose
 * type is as large as what they hold allows. Nothing here knows what is said.
 */

export interface Font {
  family: string;
  weight: number;
  /** Letters closer (-) or wider (+), in parts of their size. */
  spacing?: number;
  capitals?: boolean;
}

export interface Line {
  color: string;
  align?: CanvasTextAlign;
}

export class PageSheet {
  readonly pen: CanvasRenderingContext2D;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.pen = canvas.getContext("2d", { alpha: false })!;
    this.pen.textBaseline = "alphabetic";
  }

  private set({ family, weight, spacing }: Font, px: number): void {
    const { pen } = this;
    pen.font = `${weight} ${px}px ${family}`;
    // A browser that can't set letters apart leaves them as they are.
    if ("letterSpacing" in pen) pen.letterSpacing = `${(spacing ?? 0) * px}px`;
  }

  width(text: string, font: Font, px: number): number {
    this.set(font, px);
    const { width } = this.pen.measureText(cased(text, font));
    // The last letter needs no space after it.
    return "letterSpacing" in this.pen
      ? width - (font.spacing ?? 0) * px
      : width;
  }

  /** Writes a line; `y` is the foot of its letters. */
  text(
    text: string,
    x: number,
    y: number,
    font: Font,
    px: number,
    { color, align = "left" }: Line,
  ): void {
    const { pen } = this;
    const w = align === "left" ? 0 : this.width(text, font, px);
    this.set(font, px);
    pen.fillStyle = color;
    pen.textAlign = "left";
    const from = align === "right" ? x - w : align === "center" ? x - w / 2 : x;
    pen.fillText(cased(text, font), from, y);
  }

  /** Cut into lines no wider than that. */
  wrap(text: string, font: Font, px: number, width: number): string[] {
    const lines: string[] = [];
    let line = "";
    // Not at a no-break space, nor between a figure and what it counts: "12 %",
    // "355 mille", "27 navires".
    const whole = text.replace(/(^|\s)([\d.,]+) (?=\p{Ll})/gu, "$1$2\u00a0");
    for (const word of whole.split(/[ \n]+/)) {
      const next = line === "" ? word : `${line} ${word}`;
      if (line !== "" && this.width(next, font, px) > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line !== "") lines.push(line);
    return lines;
  }

  /** The largest size at which it takes no more lines than that. */
  fit(
    text: string,
    font: Font,
    width: number,
    { from, to, lines }: { from: number; to: number; lines: number },
  ): { px: number; lines: string[] } {
    for (let px = from; ; px -= 2) {
      const cut = this.wrap(text, font, px, width);
      const isIn = cut.every((l) => this.width(l, font, px) <= width);
      if (cut.length <= lines && isIn) return { px, lines: balanced(cut) };
      if (px - 2 < to)
        return { px, lines: this.short(cut, font, px, width, lines) };
    }
  }

  private short(
    cut: string[],
    font: Font,
    px: number,
    width: number,
    lines: number,
  ): string[] {
    const kept = cut.slice(0, lines);
    const isCut = cut.length > lines;
    return kept.map((line, i) => {
      let text = isCut && i === lines - 1 ? `${line}…` : line;
      while (this.width(text, font, px) > width && text.length > 2) {
        text = `${text.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
      }
      return text;
    });
  }

  rule(x: number, y: number, w: number, h: number, color: string): void {
    this.pen.fillStyle = color;
    this.pen.fillRect(
      Math.round(x),
      Math.round(y),
      Math.round(w),
      Math.round(h),
    );
  }
}

const cased = (text: string, { capitals }: Font) =>
  capitals === true ? text.toLocaleUpperCase() : text;

/** No lonely word on the last of two lines. */
function balanced(lines: string[]): string[] {
  if (lines.length !== 2) return lines;
  const words = lines.join(" ").split(" ");
  let best = lines;
  let least = Infinity;
  for (let i = 1; i < words.length; i++) {
    const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
    // By their letters: close enough to choose where to cut.
    const longest = Math.max(two[0].length, two[1].length);
    if (longest < least) {
      least = longest;
      best = two;
    }
  }
  const was = Math.max(lines[0].length, lines[1].length);
  return least <= was ? best : lines;
}

/** Something a column holds: how tall it is at a size of type, and how it is
 *  drawn there. */
export interface Block {
  height(px: number, width: number): number;
  draw(px: number, x: number, y: number, width: number): void;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Setting {
  /** The largest and the smallest type. */
  from: number;
  to: number;
  /** Between two columns. */
  gutter: number;
  /** Between two blocks, in parts of the type's size. */
  gap: number;
}

type Sets = readonly (readonly Block[])[];

const widthOf = (n: number, w: number, gutter: number) =>
  (w - gutter * (n - 1)) / Math.max(1, n);

const tall = (set: readonly Block[], px: number, w: number, gap: number) =>
  set.reduce((h, b) => h + b.height(px, w), 0) + (set.length - 1) * gap * px;

/** The room columns take across a width at their largest type. */
export function tallest(
  sets: Sets,
  width: number,
  { from, gutter, gap }: Setting,
): number {
  const w = widthOf(sets.length, width, gutter);
  return Math.ceil(Math.max(0, ...sets.map((s) => tall(s, from, w, gap))));
}

/** The part of the columns left bare under those that end first, 0..1. */
export function bareness(
  sets: Sets,
  width: number,
  { from, gutter, gap }: Setting,
): number {
  const w = widthOf(sets.length, width, gutter);
  const highs = sets.map((s) => tall(s, from, w, gap));
  const most = Math.max(1, ...highs);
  return highs.reduce((n, h) => n + (1 - h / most) / highs.length, 0);
}

/**
 * Sets blocks in columns side by side, all in the same size of type: the
 * largest at which each column holds in the box. What room is left goes
 * between the blocks of a column.
 */
export function columns(
  sets: Sets,
  box: Box,
  {
    from,
    to,
    gutter,
    gap,
    between,
  }: Setting & {
    /** Draws what parts two blocks of a column, at the middle of the gap. */
    between?: (x: number, y: number, w: number) => void;
  },
): void {
  if (sets.length === 0) return;
  const w = widthOf(sets.length, box.w, gutter);
  let px = from;
  while (px > to && sets.some((s) => tall(s, px, w, gap) > box.h)) px -= 0.5;
  for (const [i, set] of sets.entries()) {
    const x = box.x + i * (w + gutter);
    // A column with little in it doesn't fall apart.
    const spare = Math.max(0, box.h - tall(set, px, w, gap));
    const more =
      set.length > 1 ? Math.min(spare / (set.length - 1), 2 * px) : 0;
    let y = box.y;
    for (const [k, block] of set.entries()) {
      if (k > 0) {
        between?.(x, y + (gap * px + more) / 2, w);
        y += gap * px + more;
      }
      block.draw(px, x, y, w);
      y += block.height(px, w);
    }
  }
}
