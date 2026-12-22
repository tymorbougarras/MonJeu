/**
 * How far a country's land, as the map shows it, stays from the colours of
 * the sea. A country's colour is laid over the painted ground, which shows
 * through: a frank blue over green fields comes out as the very teal of the
 * coast, and the country reads as water.
 *
 * Used by assign_tones.ts to choose the colours, and by tests/SeaGap.test.ts
 * to refuse one that drowns.
 */
import { type Colord, colord, extend } from "colord";
import labPlugin from "colord/plugins/lab";
import fs from "node:fs";
import path from "node:path";

extend([labPlugin]);

const GL = path.resolve(import.meta.dirname, "../../src/client/render/gl");

type Rgb = readonly [number, number, number];
type Sea = "open" | "lagoon" | "green" | "dark";

/** Of the eight depths of each sea, the ones that cover some room next to
 *  land: the last step or two are the surf. */
const DEPTHS: Record<Sea, readonly [number, number]> = {
  open: [0, 6],
  lagoon: [1, 5],
  green: [1, 5],
  dark: [0, 5],
};

/** The grounds a country lies on (0..1), and the seas that touch them. */
const GROUNDS: readonly { rgb: Rgb; seas: readonly Sea[]; snow?: true }[] = [
  { rgb: [0.3, 0.46, 0.28], seas: ["open", "dark", "green"] },
  { rgb: [0.43, 0.55, 0.31], seas: ["open", "dark", "green", "lagoon"] },
  { rgb: [0.68, 0.64, 0.41], seas: ["open", "dark", "green"] },
  { rgb: [0.88, 0.74, 0.5], seas: ["open", "lagoon"] },
  { rgb: [0.57, 0.56, 0.44], seas: ["open", "dark", "lagoon"] },
  { rgb: [0.83, 0.88, 0.95], seas: ["open", "dark"], snow: true },
];

/** CIEDE2000 under which two flat colours side by side read as one. The
 *  green and the snow are rarer, and never the whole of a coast. */
export const APART = 10;
const RARE = 8;

function vec3s(glsl: string, table: string): Rgb[] {
  const body = new RegExp(`${table}\\[[^=]*= vec3\\[\\]\\(([\\s\\S]*?)\\n\\);`);
  const found = body.exec(glsl);
  if (found === null) throw new Error(`no ${table} in paint.frag.glsl`);
  return [...found[1].matchAll(/vec3\(([^)]+)\)/g)].map(
    (m) => m[1].split(",").map(Number) as unknown as Rgb,
  );
}

const paint = fs.readFileSync(
  path.join(GL, "shaders/terrain/paint.frag.glsl"),
  "utf8",
);
const open = vec3s(paint, "SEA");
const others = vec3s(paint, "WATER");
const SEAS: Record<Sea, Colord[]> = {
  open: open.map(paintOf),
  lagoon: others.slice(0, 8).map(paintOf),
  green: others.slice(16, 24).map(paintOf),
  dark: others.slice(24, 32).map(paintOf),
};
const { territoryAlpha, territorySaturation } = JSON.parse(
  fs.readFileSync(path.join(GL, "render-settings.json"), "utf8"),
).mapOverlay as { territoryAlpha: number; territorySaturation: number };

function paintOf([r, g, b]: Rgb): Colord {
  return colord({ r: r * 255, g: g * 255, b: b * 255 });
}

/** The colour of a country's land over a ground (territory.frag.glsl). */
function landOf(tone: Colord, ground: Rgb): Colord {
  const { r, g, b } = tone.toRgb();
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const shown = [r, g, b].map(
    (c, i) =>
      (luma + (c - luma) * territorySaturation) * territoryAlpha +
      ground[i] * 255 * (1 - territoryAlpha),
  );
  return colord({ r: shown[0], g: shown[1], b: shown[2] });
}

/**
 * How far a country of this colour stays from the sea, 1 being just enough.
 * `snows`: whether its land is ever white.
 */
export function seaGap(tone: Colord, snows = true): number {
  let least = Infinity;
  for (const { rgb, seas, snow } of GROUNDS) {
    if (snow && !snows) continue;
    const land = landOf(tone, rgb);
    for (const sea of seas) {
      const [from, to] = DEPTHS[sea];
      const apart = snow || sea === "green" ? RARE : APART;
      for (let i = from; i <= to; i++) {
        least = Math.min(least, (land.delta(SEAS[sea][i]) * 100) / apart);
      }
    }
  }
  return least;
}

/** Whether a nation that starts here ever sees its land white. */
export function snowsAt(y: number, mapHeight: number): boolean {
  return Math.abs(90.3 - (y / mapHeight) * 175.5) > 38;
}
