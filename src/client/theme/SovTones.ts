import { type Colord, colord, extend } from "colord";
import labPlugin from "colord/plugins/lab";
import lchPlugin from "colord/plugins/lch";
import { ASSIGNED_TONES } from "./SovToneAssignments";

extend([lchPlugin, labPlugin]);

/**
 * SovNation draws every country in two tones: a main colour for its land and
 * a second one for its borders, its units, its ships and its buildings.
 * Real nations take them from their flag (Tunisia red and white, Spain red
 * and yellow…); everyone else gets one of the pairs below. All of them go
 * through `soften`, so the map stays calm, never neon.
 */
export type Tones = { primary: Colord; secondary: Colord };

/** Flag colours of the nations of the Earth map, keyed by their flag file. */
export const FLAG_TONES: Record<string, [string, string]> = {
  Alaska: ["#0f204b", "#ffb612"],
  "Australian Aboriginal Flag": ["#c8102e", "#ffd100"],
  California: ["#b22234", "#f5f0e6"],
  Kansas: ["#002f87", "#ffd100"],
  Massachusetts: ["#0033a0", "#ffffff"],
  Michigan: ["#002d72", "#d4a017"],
  Minnesota: ["#002d62", "#ffffff"],
  Mississippi: ["#002f6c", "#bf0a30"],
  Montana: ["#002f6c", "#ffc72c"],
  Nunavut: ["#ffc72c", "#d4202c"],
  Quebec: ["#003da5", "#ffffff"],
  Siberia: ["#00843d", "#ffffff"],
  Texas: ["#002868", "#bf0a30"],
  Utah: ["#002868", "#cfa437"],
  Washington: ["#005e3a", "#ffd100"],
  Yukon: ["#2c7a3e", "#1a4fa0"],
  ae: ["#00732f", "#ff0000"],
  af: ["#d32011", "#007a36"],
  alberta: ["#002f87", "#f6c900"],
  amazonas: ["#2a4aa6", "#d52b1e"],
  ao: ["#cc092f", "#000000"],
  aq: ["#3a7dce", "#ffffff"],
  ar: ["#74acdf", "#f6b40e"],
  au: ["#012169", "#e4002b"],
  bd: ["#006a4e", "#f42a41"],
  bg: ["#00966e", "#d62612"],
  bo: ["#007934", "#f9e300"],
  br: ["#009c3b", "#ffdf00"],
  britishcolumbia: ["#002d72", "#d52b1e"],
  by: ["#c8313e", "#4aa657"],
  ca: ["#d52b1e", "#ffffff"],
  cd: ["#007fff", "#ce1021"],
  cf: ["#003082", "#ffce00"],
  cl: ["#d52b1e", "#0039a6"],
  cn: ["#ee1c25", "#ffff00"],
  co: ["#fcd116", "#003893"],
  de: ["#ffce00", "#000000"],
  dz: ["#006233", "#ffffff"],
  eg: ["#ce1126", "#c09300"],
  es: ["#aa151b", "#f1bf00"],
  et: ["#078930", "#fcdd09"],
  fi: ["#002f6c", "#ffffff"],
  fj: ["#68bfe5", "#002868"],
  fr: ["#0055a4", "#ef4135"],
  ga: ["#009e60", "#fcd116"],
  gb: ["#012169", "#c8102e"],
  ge: ["#e8112d", "#ffffff"],
  gl: ["#d00c33", "#ffffff"],
  gr: ["#0d5eaf", "#ffffff"],
  hu: ["#cd2a3e", "#436f4d"],
  id: ["#ce1126", "#ffffff"],
  ie: ["#169b62", "#ff883e"],
  in: ["#ff9933", "#138808"],
  iq: ["#ce1126", "#007a3d"],
  ir: ["#239f40", "#da0000"],
  is: ["#02529c", "#dc1e35"],
  it: ["#009246", "#ce2b37"],
  jp: ["#bc002d", "#ffffff"],
  kp: ["#ed1c27", "#024fa2"],
  kr: ["#0047a0", "#cd2e3a"],
  kz: ["#00afca", "#fec50c"],
  lr: ["#bf0a30", "#002868"],
  ly: ["#239e46", "#e70013"],
  ma: ["#c1272d", "#006233"],
  manitoba: ["#cf142b", "#012169"],
  mg: ["#fc3d32", "#007e3a"],
  ml: ["#14b53a", "#fcd116"],
  mm: ["#34b233", "#fecb00"],
  mn: ["#c4272f", "#015197"],
  mr: ["#006233", "#ffc400"],
  mx: ["#006847", "#ce1126"],
  my: ["#010066", "#cc0001"],
  mz: ["#007168", "#fce100"],
  na: ["#003580", "#009543"],
  ne: ["#e05206", "#0db02b"],
  newfoundlandandlabrador: ["#1a4fa0", "#ce1126"],
  ng: ["#008751", "#ffffff"],
  ni: ["#0067c6", "#ffffff"],
  no: ["#ba0c2f", "#00205b"],
  northwestterritories: ["#0066cc", "#ffffff"],
  np: ["#dc143c", "#003893"],
  nz: ["#00247d", "#cc142b"],
  pe: ["#d91023", "#ffffff"],
  pg: ["#ce1126", "#000000"],
  ph: ["#0038a8", "#fcd116"],
  pk: ["#01411c", "#ffffff"],
  pl: ["#dc143c", "#ffffff"],
  ro: ["#fcd116", "#002b7f"],
  ru: ["#0039a6", "#d52b1e"],
  sa: ["#006c35", "#ffffff"],
  saskatchewan: ["#006a4d", "#f6c900"],
  sd: ["#d21034", "#007229"],
  se: ["#006aa7", "#fecc00"],
  so: ["#4189dd", "#ffffff"],
  sy: ["#ce1126", "#007a3d"],
  td: ["#fecb00", "#c60c30"],
  th: ["#2d2a4a", "#a51931"],
  tm: ["#00843d", "#d22630"],
  tn: ["#e70013", "#ffffff"],
  tr: ["#e30a17", "#ffffff"],
  tz: ["#1eb53a", "#00a3dd"],
  ua: ["#0057b7", "#ffd700"],
  us: ["#3c3b6e", "#b22234"],
  ve: ["#ffcc00", "#00247d"],
  vn: ["#da251d", "#ffff00"],
  ye: ["#ce1126", "#000000"],
  za: ["#007749", "#ffb81c"],
  zw: ["#319208", "#ffd200"],
};

/** Pairs for players, and for nations whose flag isn't listed. None of them
 *  is a colour of the sea (scripts/sovnation/sea_gap.ts). */
export const TONE_PAIRS: [string, string][] = [
  ["#8c2f39", "#e9d8a6"],
  ["#5b3f8c", "#f0e3c0"],
  ["#d9542b", "#f2e3c0"],
  ["#5a50d8", "#ee6c4d"],
  ["#6a994e", "#f2e8cf"],
  ["#b56576", "#355070"],
  ["#e09f3e", "#540b0e"],
  ["#7f8df0", "#f1faee"],
  ["#7f5539", "#ede0d4"],
  ["#9d4edd", "#ffd166"],
  ["#3fae4f", "#264653"],
  ["#c06c84", "#f8b195"],
  ["#386641", "#bc4749"],
  ["#7a4bf0", "#f4f1de"],
  ["#bc6c25", "#283618"],
  ["#6d597a", "#eaac8b"],
  ["#d1497a", "#ffd166"],
  ["#9a031e", "#fb8b24"],
  ["#5f0f40", "#e36414"],
  ["#a3b84a", "#5a3f86"],
  ["#7b6d8d", "#f2d0a4"],
  ["#588157", "#dad7cd"],
  ["#d4a373", "#3e2723"],
  ["#e07a8b", "#5b2333"],
];

const CREAM = "#efe6d2";
const SOOT = "#2b2233";

/**
 * Tone a pair down for the map: the main colour gets a calm lightness and
 * at most a moderate chroma; pure white and black become cream and soot.
 * A white or black main colour swaps with the other one, so land is never
 * drawn white on the cream terrain.
 */
export function soften(primaryHex: string, secondaryHex: string): Tones {
  let a = colord(primaryHex).toLch();
  let b = colord(secondaryHex).toLch();
  if (a.l > 85 || a.l < 15 || (a.c < 8 && b.c >= 8)) {
    [a, b] = [b, a];
  }
  const primary = colord({
    l: clamp(a.l, 42, 68),
    c: Math.min(a.c * 0.8, 50),
    h: a.h,
  });
  let secondary: Colord;
  if (b.l > 88 && b.c < 12) {
    secondary = colord(CREAM);
  } else if (b.l < 15) {
    secondary = colord(SOOT);
  } else {
    secondary = colord({
      l: clamp(b.l, 28, 86),
      c: Math.min(b.c * 0.85, 58),
      h: b.h,
    });
  }
  // Two tones that read as one would waste the second: push it apart.
  if (primary.delta(secondary) < 0.15) {
    secondary =
      primary.toLch().l > 55 ? secondary.darken(0.25) : secondary.lighten(0.3);
  }
  return { primary, secondary };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * The flag file name in a nation's flag path ("/flags/tn.svg" → "tn"), also
 * under the hashed name a build gives it ("/flags/tn.0c9c437b360d.svg").
 */
export function flagKey(flagPath: string | undefined): string | null {
  if (!flagPath) return null;
  const m = /\/flags\/([^/]+?)(?:\.[0-9a-f]{8,})?\.svg$/.exec(
    decodeURIComponent(flagPath),
  );
  return m ? m[1] : null;
}

const toneCache = new Map<string, Tones | null>();

/**
 * Tones for a flag, or null when the flag isn't listed. Nations of the
 * Earth map use the rarity-balanced pair from ASSIGNED_TONES (see
 * scripts/sovnation/assign_tones.ts), so neighbours never share a colour;
 * other flags fall back to their softened flag colours.
 */
export function flagTones(flagPath: string | undefined): Tones | null {
  const key = flagKey(flagPath);
  if (key === null) return null;
  const cached = toneCache.get(key);
  if (cached !== undefined) return cached;
  const assigned = ASSIGNED_TONES[key];
  const pair = FLAG_TONES[key];
  const tones = assigned
    ? { primary: colord(assigned[0]), secondary: colord(assigned[1]) }
    : pair
      ? soften(pair[0], pair[1])
      : null;
  toneCache.set(key, tones);
  return tones;
}

/** Every pair of TONE_PAIRS, softened. */
export const SOFT_PAIRS: Tones[] = TONE_PAIRS.map(([a, b]) => soften(a, b));
