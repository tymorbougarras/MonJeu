import displayUrl from "../../fonts/sovnation/SovDisplayL.woff2?url";
import sansUrl from "../../fonts/sovnation/SovSans.woff2?url";
import sansLUrl from "../../fonts/sovnation/SovSansL.woff2?url";

/**
 * The film's words, in the game's own pixel letters: each text is written
 * once at its font's own size and kept as whole pixels.
 */

export interface Mask {
  w: number;
  h: number;
  /** Rows from its top to the foot of its letters. */
  base: number;
  /** 1 where the letters are. */
  on: Uint8Array;
}

/** Which letters: their name and their own size. */
export const FACES = {
  /** Capitals of 12 rows: names on the map, long lines. No smaller: the video
   *  is watched on a phone. */
  text: { family: "SovFilmSans", url: sansUrl, px: 16 },
  /** Of 18: great names, lines. */
  great: { family: "SovFilmSansL", url: sansLUrl, px: 24 },
  /** Of 23: titles, tall and narrow. */
  title: { family: "SovFilmDisplay", url: displayUrl, px: 32 },
} as const;
export type Face = keyof typeof FACES;

export interface Letters {
  mask(text: string, face: Face): Mask;
}

let loading: Promise<unknown> | null = null;

/** Writes with the page's canvas; without a font, with the browser's own. */
export class PageLetters implements Letters {
  private readonly pen: CanvasRenderingContext2D;
  private readonly masks = new Map<string, Mask>();

  constructor() {
    const canvas = document.createElement("canvas");
    this.pen = canvas.getContext("2d", { willReadFrequently: true })!;
  }

  static async load(): Promise<PageLetters> {
    loading ??= Promise.all(
      Object.values(FACES).map(({ family, url }) =>
        new FontFace(family, `url(${url})`)
          .load()
          .then((f) => document.fonts.add(f))
          .catch((e: unknown) => console.warn("film letters", e)),
      ),
    );
    await loading;
    return new PageLetters();
  }

  mask(said: string, face: Face): Mask {
    // A space no wider than another: the fonts have no thin one.
    const text = said.replace(/\u202f/g, "\u00a0");
    const key = `${face} ${text}`;
    let mask = this.masks.get(key);
    if (mask === undefined) {
      if (this.masks.size > 600) this.masks.clear();
      this.masks.set(key, (mask = this.write(text, face)));
    }
    return mask;
  }

  private write(text: string, face: Face): Mask {
    const { pen } = this;
    const { family, px } = FACES[face];
    const font = `${px}px ${family}, sans-serif`;
    pen.font = font;
    const w = Math.max(1, Math.ceil(pen.measureText(text).width) + 2);
    const h = Math.ceil(px * 1.5);
    if (pen.canvas.width < w) pen.canvas.width = w;
    if (pen.canvas.height < h) pen.canvas.height = h;
    pen.font = font;
    pen.textBaseline = "alphabetic";
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = "#fff";
    const base = Math.round(px * 1.12);
    pen.fillText(text, 1, base);
    const { data } = pen.getImageData(0, 0, w, h);
    const on = new Uint8Array(w * h);
    for (let i = 0; i < on.length; i++) on[i] = data[i * 4 + 3] > 127 ? 1 : 0;
    return cropped({ w, h, base, on });
  }
}

/** The largest letters that hold in `room`, cut short if none does. */
export function fitted(
  letters: Letters,
  text: string,
  faces: readonly Face[],
  room: number,
): Mask {
  for (const face of faces) {
    const mask = letters.mask(text, face);
    if (mask.w <= room) return mask;
  }
  const last = faces[faces.length - 1];
  const all = [...text];
  while (all.length > 1) {
    all.pop();
    const mask = letters.mask(`${all.join("").trimEnd()}…`, last);
    if (mask.w <= room) return mask;
  }
  return letters.mask(text, last);
}

/** Without the empty rows and columns around. */
function cropped({ w, h, base, on }: Mask): Mask {
  let [x0, x1, y0, y1] = [w, -1, h, -1];
  for (let i = 0; i < on.length; i++) {
    if (on[i] === 0) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) return { w: 1, h: 1, base: 1, on: new Uint8Array(1) };
  const [cw, ch] = [x1 - x0 + 1, y1 - y0 + 1];
  const out = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) {
    const from = (y + y0) * w + x0;
    out.set(on.subarray(from, from + cw), y * cw);
  }
  return { w: cw, h: ch, base: base - y0, on: out };
}
