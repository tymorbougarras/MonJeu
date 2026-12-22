/**
 * SovNation: give every nation of the Earth map the rarest tones it can
 * get from its flag, so neighbours never read as one blob of red.
 *
 * Run: npx tsx scripts/sovnation/assign_tones.ts
 * Writes src/client/theme/SovToneAssignments.ts.
 *
 * For each nation the candidates are its flag's two colours either way
 * round, each nudged in hue, lightness and chroma. A candidate costs its
 * distance from the real flag, plus how close it comes to the colours
 * already given to nearby nations (weighted by spawn distance) and, a
 * little, to every other nation. A greedy pass (most crowded first) then
 * a few improvement passes settle the assignment.
 *
 * No candidate may read as water (sea_gap.ts). A nation keeps the colours it
 * already has, which players know, unless they drown in the sea; `--all`
 * chooses every one again.
 */
import { type Colord, colord } from "colord";
import fs from "node:fs";
import path from "node:path";
import { ASSIGNED_TONES } from "../../src/client/theme/SovToneAssignments";
import {
  FLAG_TONES,
  soften,
  type Tones,
} from "../../src/client/theme/SovTones";
import { seaGap, snowsAt } from "./sea_gap";

const ROOT = path.resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(
  fs.readFileSync(
    path.join(ROOT, "resources/maps/world4000/manifest.json"),
    "utf8",
  ),
) as {
  map: { height: number };
  nations: { coordinates: [number, number]; flag: string; name: string }[];
};

/**
 * Chosen by eye: the blues and teals of these flags are the sea's own. They
 * lean to the violet, grow pale or deep, or the flag's other colour takes the
 * land, whichever still says whose flag it is.
 */
const PICKED: Record<string, [string, string]> = {
  // Royal blue, bright or deep.
  fr: ["#605dc4", "#d55e4c"],
  kr: ["#5f59bd", "#bf4243"],
  cf: ["#5348aa", "#f6d064"],
  britishcolumbia: ["#5b51ae", "#bc4c37"],
  Quebec: ["#6664cf", "#efe6d2"],
  nz: ["#6c6dd4", "#b63d3a"],
  ni: ["#776ed5", "#efe6d2"],
  ua: ["#7981ea", "#f3d465"],
  is: ["#8a98fb", "#c34745"],
  Texas: ["#9096ea", "#af3139"],
  fi: ["#5b4f77", "#efe6d2"],
  // The pale blue of a clear sky.
  cd: ["#98a1ff", "#b54036"],
  ar: ["#adb9fb", "#ebb854"],
  gr: ["#b2b7ff", "#2f4a9a"],
  kz: ["#b3bcff", "#c9962e"],
  northwestterritories: ["#b0b6ff", "#2f4a9a"],
  fj: ["#b9beff", "#313f79"],
  aq: ["#8088e0", "#efe6d2"],
  // Greens that are leaves, not lagoons.
  sa: ["#00a86b", "#efe6d2"],
  ie: ["#009d5d", "#f19056"],
  bg: ["#3f9a4a", "#ba4c34"],
  ng: ["#2f7d35", "#efe6d2"],
  bd: ["#2a7f3f", "#d55654"],
  Washington: ["#74906f", "#f7d365"],
  saskatchewan: ["#305d4c", "#eecb5e"],
  // The flag's other colour.
  se: ["#e3c64f", "#2a699d"],
  np: ["#b0304f", "#2f4a9a"],
  Mississippi: ["#c9486f", "#2c4177"],
  tz: ["#79b548", "#2b8fc4"],
};

type Cand = { tones: Tones; pref: number };
type Nation = { key: string; x: number; y: number; cands: Cand[] };

const HUE = [0, 10, -10, 20, -20, 32, -32, 45, -45];
const LIGHT = [0, 8, -8, 15, -15];
const CHROMA = [1, 1.15, 0.75];
const T = 0.24; // below this CIEDE2000/100 distance two colours clash

function variants(base: Tones, swapPenalty: number): Cand[] {
  const out: Cand[] = [];
  const p = base.primary.toLch();
  for (const dh of HUE)
    for (const dl of LIGHT)
      for (const cs of CHROMA) {
        const primary = colord({
          l: Math.min(72, Math.max(36, p.l + dl)),
          c: Math.min(54, p.c * cs),
          h: (p.h + dh + 360) % 360,
        });
        let secondary = base.secondary;
        if (primary.delta(secondary) < 0.15) {
          secondary =
            primary.toLch().l > 55
              ? secondary.darken(0.25)
              : secondary.lighten(0.3);
        }
        out.push({
          tones: { primary, secondary },
          pref:
            swapPenalty +
            Math.abs(dh) / 55 +
            Math.abs(dl) / 35 +
            (cs === 1 ? 0 : 0.12),
        });
      }
  return out;
}

const nations: Nation[] = [];
for (const n of manifest.nations) {
  const pair = FLAG_TONES[n.flag];
  // A flag used by several nations (Antarctica's bases…) gets one colour.
  if (!pair || nations.some((m) => m.key === n.flag)) continue;
  const a = soften(pair[0], pair[1]);
  const b = soften(pair[1], pair[0]);
  const had = PICKED[n.flag] ?? ASSIGNED_TONES[n.flag];
  const snows = snowsAt(n.coordinates[1], manifest.map.height);
  const dry = (c: Cand) => seaGap(c.tones.primary, snows) >= 1;
  const kept: Cand | null =
    had && (n.flag in PICKED || !process.argv.includes("--all"))
      ? {
          tones: { primary: colord(had[0]), secondary: colord(had[1]) },
          pref: 0,
        }
      : null;
  const all = variants(a, 0);
  if (a.primary.toHex() !== b.primary.toHex()) all.push(...variants(b, 0.3));
  const cands = kept !== null && dry(kept) ? [kept] : all.filter(dry);
  if (cands.length === 0) throw new Error(`${n.flag} reads as water`);
  if (kept !== null && cands[0] !== kept) console.log("changes", n.flag);
  nations.push({
    key: n.flag,
    x: n.coordinates[0],
    y: n.coordinates[1],
    cands,
  });
}

const W = 4120;
function weight(a: Nation, b: Nation): number {
  let dx = Math.abs(a.x - b.x);
  dx = Math.min(dx, W - dx);
  const d = Math.hypot(dx, a.y - b.y);
  return Math.exp(-d / 260) + 0.04;
}

const chosen = new Map<Nation, Colord>();
function cost(n: Nation, c: Cand): number {
  let clash = 0;
  for (const [m, col] of chosen) {
    if (m === n) continue;
    const d = c.tones.primary.delta(col);
    if (d < T) clash += weight(n, m) * (T - d) * (T - d);
  }
  return c.pref * 0.5 + clash * 40;
}

const pick = new Map<Nation, Cand>();
const crowd = (n: Nation) =>
  nations.reduce((s, m) => (m === n ? s : s + weight(n, m)), 0);
const order = [...nations].sort(
  (a, b) => crowd(b) - crowd(a) || (a.key < b.key ? -1 : 1),
);

function report(label: string) {
  let clashes = 0;
  for (let i = 0; i < nations.length; i++)
    for (let j = i + 1; j < nations.length; j++) {
      const a = nations[i],
        b = nations[j];
      if (weight(a, b) < 0.35) continue;
      const ca = pick.get(a)?.tones.primary ?? a.cands[0].tones.primary;
      const cb = pick.get(b)?.tones.primary ?? b.cands[0].tones.primary;
      if (ca.delta(cb) < 0.12) clashes++;
    }
  console.log(`${label}: ${clashes} near-identical neighbour pairs`);
}
report("flag colours as is");

for (const n of order) {
  let best = n.cands[0],
    bc = Infinity;
  for (const c of n.cands) {
    const v = cost(n, c);
    if (v < bc) {
      bc = v;
      best = c;
    }
  }
  pick.set(n, best);
  chosen.set(n, best.tones.primary);
}
for (let pass = 0; pass < 4; pass++) {
  for (const n of order) {
    let best = pick.get(n)!,
      bc = cost(n, best);
    for (const c of n.cands) {
      const v = cost(n, c);
      if (v < bc - 1e-9) {
        bc = v;
        best = c;
      }
    }
    pick.set(n, best);
    chosen.set(n, best.tones.primary);
  }
}
report("assigned");

const written: Record<string, [string, string]> = {
  ...ASSIGNED_TONES,
  ...PICKED,
};
for (const [n, { tones }] of pick) {
  written[n.key] = [tones.primary.toHex(), tones.secondary.toHex()];
}
const lines = Object.entries(written)
  .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([key, pair]) => `  ${JSON.stringify(key)}: ${JSON.stringify(pair)},`);
fs.writeFileSync(
  path.join(ROOT, "src/client/theme/SovToneAssignments.ts"),
  `// Generated by scripts/sovnation/assign_tones.ts — do not edit by hand.\n` +
    `// Softened [land, second tone] per flag of the Earth map, chosen so that\n` +
    `// neighbours get the rarest colours their flags allow.\n` +
    `export const ASSIGNED_TONES: Record<string, [string, string]> = {\n${lines.join("\n")}\n};\n`,
);
console.log("wrote", pick.size, "nations");
