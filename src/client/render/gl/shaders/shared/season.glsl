// The seasons, as the whole map sees them (utils/Season.ts). They only exist
// on the Earth. Where there is ice and snow is what the engine says: a place
// has its frost, how deep the winter must be to reach it (0..255), and the
// season a level for each side of the equator.

uniform float uSeason;    // 0..1, the year from January to December
uniform float uPolar;     // 1 on the Earth
uniform float uRows;      // tiles from the top of the map to its bottom
uniform sampler2D uFrost; // a texel to 2 x 2 tiles: its frost, and how
                          // much a cold wave freezes it (utils/Frost.ts)
uniform vec2 uSnow;       // land of that frost or less is under snow: north, south
uniform vec2 uIce;        // water of that frost or less is ice
uniform float uForever;   // land of that frost or less is always under snow

const float NO_FROST = 254.5;
const float NEVER = -999.0;

// Degrees north of the equator, for a row of the map.
float northOf(float row) {
  return uPolar > 0.5 ? 90.3 - row / uRows * 175.5 : 0.0;
}

// 0 in summer, 1 in the middle of the winter of this side of the Earth.
float winterAt(float north) {
  float w = 0.5 + 0.5 * cos(uSeason * 6.28318);
  return north > 0.0 ? w : 1.0 - w;
}

float frostAt(ivec2 tile) {
  if (uPolar < 0.5) return 255.0;
  return floor(texelFetch(uFrost, tile >> 1, 0).r * 255.0 + 0.5);
}

// How far beyond what it takes the winter is: nothing there under 0. `levels`
// is uSnow or uIce.
float depthOf(vec2 levels, float frost, float row) {
  if (frost > NO_FROST) return NEVER;
  return (row < uRows * 266.0 / 515.0 ? levels.x : levels.y) - frost + 0.01;
}

// The same for the water there: by this winter, or by a cold wave. Loose floes
// come with the first, solid ice in the middle of it.
float iceAt(ivec2 tile, float row) {
  if (uPolar < 0.5) return NEVER;
  vec2 f = texelFetch(uFrost, tile >> 1, 0).rg;
  float depth = depthOf(uIce, floor(f.r * 255.0 + 0.5), row);
  return f.g > 0.0 ? max(depth, f.g * 24.0 - 10.0) : depth;
}

// How thick the snow lies on the plains there, 0..1.
float snowAt(ivec2 tile) {
  float depth = depthOf(uSnow, frostAt(tile), float(tile.y));
  return depth < 0.0 ? 0.0 : 0.5 + 0.5 * smoothstep(0.0, 14.0, depth);
}

// How many of the broad leaves have turned there, 0..1.
float turningAt(float north) {
  float away = abs(north);
  float when = fract(uSeason + (north > 0.0 ? 0.0 : 0.5));
  return smoothstep(0.68, 0.8, when) * smoothstep(0.98, 0.88, when) *
    smoothstep(28.0, 38.0, away) * smoothstep(66.0, 56.0, away);
}
