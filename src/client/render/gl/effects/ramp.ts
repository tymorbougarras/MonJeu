/**
 * The colours every SovNation effect shares, from white heat to smoke, taken
 * from the game's own champagne and bordeaux. One table for all of them: a
 * bomb, a MIRV's warhead and a spark at the front are the same fire.
 */
export const FIRE_RAMP = [
  "#fffaf0",
  "#ffeaa8",
  "#ffc04d",
  "#f5792c",
  "#c23a2b",
  "#6b2338",
  "#3a2836",
] as const;

export const SMOKE_RAMP = [
  "#d8c7ba",
  "#ab9a9a",
  "#7d6d78",
  "#564a5a",
  "#3a3040",
] as const;

/** Earth thrown up, from sunlit dust to wet clods. */
export const EARTH_RAMP = [
  "#ecd8b0",
  "#c8a677",
  "#97744f",
  "#654a39",
  "#3b2b2a",
] as const;

/** Electricity: the only cold light on the map. */
export const ICE_RAMP = [
  "#ffffff",
  "#d2f4ff",
  "#86d2ff",
  "#4a8ae6",
  "#3a4590",
] as const;

function vec3(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return `vec3(${c.map((v) => (v / 255).toFixed(4)).join(", ")})`;
}

function stepper(name: string, colors: readonly string[]): string {
  const n = colors.length;
  return (
    `vec3 ${name}(float t) {\n` +
    `  float i = clamp(floor(t * ${n}.0), 0.0, ${n - 1}.0);\n` +
    colors
      .slice(0, -1)
      .map((c, i) => `  if (i < ${i}.5) return ${vec3(c)};\n`)
      .join("") +
    `  return ${vec3(colors[n - 1])};\n}\n`
  );
}

/** `fireStep(t)` and its like, t from 0 (hottest, lightest) to 1. */
export const RAMP_GLSL =
  stepper("fireStep", FIRE_RAMP) +
  stepper("smokeStep", SMOKE_RAMP) +
  stepper("earthStep", EARTH_RAMP) +
  stepper("iceStep", ICE_RAMP);

/** Put the ramps where a shader says `#include_ramp`. */
export function withRamps(source: string): string {
  return source.replace("#include_ramp", RAMP_GLSL);
}
