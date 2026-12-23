/**
 * ArmyInk — SovNation living army: the colours armies are painted in. Every
 * country's soldiers keep its own hue, and nearly all are as light to the eye:
 * as many of them look as dark everywhere. Never black: a green country's are
 * a deep green, and its land still shows.
 */

import { createTexture2D } from "../utils/GlUtils";
import { PALETTE_SIZE } from "../utils/PlayerPalette";

/** How light (OKLab, 0..1) they are: a soldier, the body of an army, and what
 *  the light falls on. */
export const LIGHTS = [0.32, 0.39, 0.6] as const;
/** On a pale land they are never darker than that share of its own light, */
const ON_PALE = [0.45, 0.53, 0] as const;
/** and on a dark one, never lighter than that one: darker than it, still its hue. */
const ON_DARK = [0.66, 0.78, 1.35] as const;

/**
 * How an army is painted: from how dark on it has a body, in how many steps,
 * and how much a soldier covers the land.
 */
export const INK = { THIN: 0.4, LEVELS: 4, SOLDIER: 0.9 };
/** Of its soldiers, how many catch the light: a few on a pale land, half of
 *  them on a dark one, where the others can't be told from the ground. */
const LIT = { PALE: 0.16, DARK: 0.5, FROM: 0.56, TO: 0.42 };
/** How much of its hue it keeps: the land shows through its country's own
 *  colour, and is not as vivid either. */
const VIVID = 0.8;

type Rgb = readonly [number, number, number];

/** An sRGB channel in linear light, and back. */
function linear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function coded(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.min(1, Math.max(0, v));
}

/** An sRGB colour (0..1 each) as the eye sees it: OKLab. */
export function oklab(rgb: Rgb): [number, number, number] {
  const [r, g, b] = rgb.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function srgb([L, a, b]: Rgb): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    coded(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    coded(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    coded(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** The ink of a row of LIGHTS for a land of that colour: its hue, deeper. */
export function deepened(rgb: Rgb, row: number): [number, number, number] {
  const [L, a, b] = oklab(rgb);
  const least = Math.max(LIGHTS[row], L * ON_PALE[row]);
  const to = Math.min(L * ON_DARK[row], least);
  const by = L > 0 ? (to / L) * VIVID : 0;
  return srgb([to, a * by, b * by]);
}

/** The share (0..1) of the soldiers who catch the light on that land. */
export function litOn(rgb: Rgb): number {
  const { PALE, DARK, FROM, TO } = LIT;
  const dark = Math.min(1, Math.max(0, (FROM - oklab(rgb)[0]) / (FROM - TO)));
  return PALE + (DARK - PALE) * dark;
}

/** RGBA8, a texel a country, a row for each of LIGHTS; the alpha of the first
 *  is litOn(). `palette`: RGBA32F, the land's colours on its first row. */
export function inksOf(palette: Float32Array, wide: number): Uint8Array {
  const out = new Uint8Array(wide * LIGHTS.length * 4);
  for (let id = 0; id < wide; id++) {
    const k = id * 4;
    if (palette[k + 3] === 0 && palette[k] === 0) continue;
    const land: Rgb = [palette[k], palette[k + 1], palette[k + 2]];
    LIGHTS.forEach((_, row) => {
      const at = (row * wide + id) * 4;
      deepened(land, row).forEach((c, i) => {
        out[at + i] = Math.round(c * 255);
      });
      out[at + 3] = row === 0 ? Math.round(litOn(land) * 255) : 255;
    });
  }
  return out;
}

export class ArmyInk {
  readonly tex: WebGLTexture;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    palette: Float32Array,
  ) {
    this.tex = createTexture2D(gl, {
      width: PALETTE_SIZE,
      height: LIGHTS.length,
      internalFormat: gl.RGBA8,
      format: gl.RGBA,
      type: gl.UNSIGNED_BYTE,
      data: inksOf(palette, PALETTE_SIZE),
    });
  }

  /** The countries' colours changed. */
  set(palette: Float32Array): void {
    const { gl } = this;
    const wide = PALETTE_SIZE;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      wide,
      LIGHTS.length,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      inksOf(palette, wide),
    );
  }

  dispose(): void {
    this.gl.deleteTexture(this.tex);
  }
}
