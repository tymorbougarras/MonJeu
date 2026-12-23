#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uTileTex;         // R16UI — tile state (for owner lookup)
uniform sampler2D  uPalette;         // RGBA32F — player colors
uniform usampler2D uTerrainTex;      // R8UI — terrain bytes (bit 7 = isLand)
uniform sampler2D  uEffect;          // RGBA32F — shared effect palette, keyed by
                                     //   ownerID. The railroad block starts at
                                     //   row RAILROAD_EFFECT_ROW_BASE; same
                                     //   layout as trail.frag.glsl (row r =
                                     //   color r's rgb; row 0.a = count,
                                     //   1.a = styleId, 2.a = scalar0,
                                     //   3.a = scalar1)

uniform vec2 uMapSize;
uniform float uZoom;
uniform float uTime;                 // seconds, for animated effect styles
uniform float uRailAlpha;
uniform float uRailFade;             // Zoom-based fade multiplier (0..1)
uniform float uRailThickness;        // Width of the line seen from afar, 1 as it is
uniform highp int uPart;                   // up close: 0 the bed, 1 the rails on it; -1: a line from afar
uniform float uGhostOwnerID;         // Player smallID for ghost rail color
uniform float uLocalPlayerID;        // Local player smallID (0 = none)
uniform vec3 uLocalRailColor;        // Rail color for the local player's rails
uniform float uHoverOwner;           // Hovered territory's owner smallID (0 = none)
uniform float uRevealAll;            // 1 while placing or picking a building: every rail shows
uniform float uRestAlpha;            // How much of the local player's rails shows the rest of the time
uniform float uNear;                 // 0..1: how much of every track shows up close
uniform vec3 uJoins;                 // x, y, radius: the tracks a planned one would join
uniform bool uCovered;               // whether a flood or a fire is anywhere: uLaid is it

#include_laid

in vec2 vWorldPos;
flat in vec4 vEnds;                  // the ends of this straight piece, tiles
flat in float vFar;                  // how far along the railroad it begins
flat in float vPlanned;              // 1: only planned
out vec4 fragColor;

// Where p is from the middle of the track: how far beside it, to the shaded
// side (the light is up-left), and how far along it, tiles.
vec2 alongRail(vec2 p) {
  vec2 way = normalize(vEnds.zw - vEnds.xy);
  vec2 side = vec2(-way.y, way.x);
  if (dot(side, vec2(0.6, 0.8)) < 0.0) side = -side;
  return vec2(dot(p - vEnds.xy, side), vFar + dot(p - vEnds.xy, way));
}

bool isWater(ivec2 t) {
  return (texelFetch(uTerrainTex, t, 0).r & 0x80u) == 0u;
}

// The same for the same place, 0..1.
float dice(float a, float b) {
  uint h = uint(int(a) + 4096) * 0x9E3779B1u + uint(int(b) + 4096) * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

const vec3 BALLAST = vec3(0.43, 0.40, 0.385);
const vec3 SLEEPER = vec3(0.37, 0.26, 0.19);
const vec3 STEEL = vec3(0.78, 0.80, 0.84);
const vec3 INK = vec3(0.16, 0.12, 0.16);
const vec3 GIRDER = vec3(0.70, 0.27, 0.25);
const vec3 PIER = vec3(0.56, 0.55, 0.58);
const vec3 DEEP = vec3(0.05, 0.12, 0.2);

// Whether tracks this far along cross water: all of their width does, or none,
// so that a bridge ends straight across them, however the shore runs.
bool isBridge(vec2 p, vec2 at) {
  vec2 way = normalize(vEnds.zw - vEnds.xy);
  vec2 side = vec2(-way.y, way.x);
  if (dot(side, vec2(0.6, 0.8)) < 0.0) side = -side;
  vec2 middle = p - side * at.x;
  return isWater(ivec2(floor(middle))) ||
    isWater(ivec2(floor(middle + side * 0.8))) ||
    isWater(ivec2(floor(middle - side * 0.8)));
}

// Up close, two tracks side by side, one each way, in pixels of a sixth or of
// a twelfth of a tile (n). Each is five and a half twelfths off the middle
// (units/Rails.ts), its rails six twelfths apart.

// A bridge, seen a little from below right like all that stands on the map:
// open sleepers over the water, a girder on either side, and the lattice that
// holds the nearer one up, on piers.
vec4 bridge(vec2 at, float n, vec4 wood) {
  float d = abs(at.x) * 12.0;
  if (wood.a > 0.0) return wood;
  if (d <= 10.0) return vec4(DEEP, 0.72);
  if (d <= 11.5) return vec4(INK * 1.3, 1.0);
  bool near = at.x > 0.0;
  if (d <= 13.5) {
    bool rivet = mod(floor(at.y * n), n / 3.0) < 1.0;
    return vec4(GIRDER * (near ? 0.95 : 1.12) * (rivet ? 1.2 : 1.0), 1.0);
  }
  if (!near) return vec4(0.0);
  float pier = mod(at.y, 5.0);
  if (pier < 1.0 && d < 19.5) {
    // The foam at its foot.
    if (d >= 18.5) return vec4(0.88, 0.95, 0.98, 0.75);
    return vec4(PIER * (d < 14.6 ? 0.55 : pier < 0.5 ? 1.08 : 0.86), 1.0);
  }
  if (d < 17.0) {
    // Crosses, half a tile each, and the bar under them.
    float x = fract(at.y * 2.0) * 6.0;
    float y = (d - 13.5) * 1.72;
    bool bar = d >= 16.0 || abs(x - y) < 0.95 || abs(6.0 - x - y) < 0.95;
    if (n > 6.0 && !bar) return vec4(DEEP, 0.6);
    return vec4(GIRDER * (n > 6.0 ? 0.68 : 0.6), 1.0);
  }
  return vec4(DEEP, d < 20.0 ? 0.32 : 0.0);
}

// What they lie on: stones and sleepers, or a bridge.
vec4 bed(vec2 at, float n, bool wet) {
  float d = abs(at.x) * 12.0;
  float k = floor(at.y * n);
  float across = floor(at.x * n);
  bool fine = n > 6.0;
  bool sleeper = fine ? mod(k, 4.0) < 2.0 : mod(k, 2.0) < 1.0;
  sleeper = sleeper && abs(d - 5.5) <= 4.0;
  // The first of its pixels has the light.
  float lit = !fine || mod(k, 4.0) < 1.0 ? 1.12 : 0.88;
  vec3 wood = SLEEPER * lit * (0.94 + 0.12 * dice(floor(k / 4.0), across));
  if (wet) return bridge(at, n, vec4(wood, sleeper ? 1.0 : 0.0));
  // Its edge is not straight: stones roll down.
  float edge = 11.4 + 1.6 * dice(floor(at.y * 4.0), at.x < 0.0 ? 7.0 : 3.0);
  if (d > edge) {
    return vec4(INK, at.x > 0.0 && d < edge + 1.4 ? 0.25 : 0.0);
  }
  if (sleeper) return vec4(wood, 0.96);
  vec3 stone = BALLAST * (0.9 + 0.22 * dice(k, across));
  stone *= at.x < -0.8 ? 1.1 : at.x > 0.8 ? 0.84 : 1.0;
  return vec4(stone, d > 10.6 ? 0.8 : 0.94);
}

// The four rails. `tint` colours them.
vec4 rails(vec2 at, float n, vec3 tint, float tinted) {
  float s = at.x * 12.0;
  float side = s < 0.0 ? -5.5 : 5.5;
  float worn = 0.92 + 0.12 * dice(floor(at.y * 2.0), side);
  vec3 steel = mix(STEEL * worn, tint, tinted);
  if (n < 12.0) {
    float off = abs(abs(s) - 5.5);
    return off > 1.9 && off < 4.1 ? vec4(steel * 0.9, 1.0) : vec4(0.0);
  }
  for (float rail = -3.0; rail < 4.0; rail += 6.0) {
    float off = s - side - rail;
    if (abs(off) <= 0.55) return vec4(steel, 1.0);
    // The side the light doesn't reach.
    if (off > 0.55 && off <= 1.5) return vec4(INK, 0.5);
  }
  return vec4(0.0);
}

// From further away, what maps draw for a railway: a dark line with light
// dashes. Wide enough to be seen, thin enough to leave the land alone.
vec4 mapLine(vec2 at, vec3 tint, float tinted) {
  float px = 1.0 / uZoom;
  float wide = 0.5 * min(0.95, max(0.3, 1.5 * px)) * uRailThickness;
  float line = 1.0 - smoothstep(wide - 0.5 * px, wide + 0.5 * px, abs(at.x));
  bool dash = ((int(floor(at.y)) >> 1) & 1) == 0;
  vec3 c = dash ? mix(vec3(0.86, 0.84, 0.8), tint, tinted) : mix(vec3(0.2, 0.17, 0.18), tint * 0.45, tinted);
  return vec4(c, line);
}

// The owner's railroad cosmetic color, if equipped. Reads the railroad block
// of the shared effect palette with trail semantics (rails are static map
// geometry like trails): the gradient/transition math mirrors trail.frag.glsl
// so the same catalog attributes look identical on both. Returns false when
// the owner has no railroad effect (count 0).
bool railroadEffectColor(int owner, out vec3 color) {
  const int rowBase = RAILROAD_EFFECT_ROW_BASE;
  int count = int(texelFetch(uEffect, ivec2(owner, rowBase), 0).a + 0.5);
  if (count <= 0) return false;
  if (count == 1) {
    // Single color — flat recolor.
    color = texelFetch(uEffect, ivec2(owner, rowBase), 0).rgb;
  } else if (int(texelFetch(uEffect, ivec2(owner, rowBase + 1), 0).a + 0.5) == 1) {
    // transition — the whole track is one color at a time, cross-fading
    // through the list. frequency = color changes per second.
    float frequency = texelFetch(uEffect, ivec2(owner, rowBase + 2), 0).a;
    float t = uTime * frequency;
    int i = int(t) % count;
    int j = (i + 1) % count;
    vec3 a = texelFetch(uEffect, ivec2(owner, rowBase + i), 0).rgb;
    vec3 b = texelFetch(uEffect, ivec2(owner, rowBase + j), 0).rgb;
    color = mix(a, b, fract(t));
  } else {
    // gradient — cyclic gradient banded across the map (world-space
    // diagonal), scrolling over time so the colors travel along the track.
    // colorSize = band width in tiles; movementSpeed = tiles/sec the bands
    // travel.
    float colorSize = max(texelFetch(uEffect, ivec2(owner, rowBase + 2), 0).a, 0.001);
    float movementSpeed = texelFetch(uEffect, ivec2(owner, rowBase + 3), 0).a;
    float cycle = colorSize * float(count);
    float phase =
      fract((vWorldPos.x + vWorldPos.y - uTime * movementSpeed) / cycle);
    float f = phase * float(count);
    int i = int(f) % count;
    int j = (i + 1) % count;
    vec3 a = texelFetch(uEffect, ivec2(owner, rowBase + i), 0).rgb;
    vec3 b = texelFetch(uEffect, ivec2(owner, rowBase + j), 0).rgb;
    color = mix(a, b, fract(f));
  }
  return true;
}

// A track under water: the flood that is drawn on the land shows through it.
// Of the bed a shadow is left, and the rails come out here and there.
vec4 drowned(vec4 c, vec2 p) {
  float deep = overLand(p);
  if (deep <= 0.0) return c;
  float under = smoothstep(0.0, 0.3, deep);
  if (uPart == 0) return vec4(c.rgb, c.a * mix(0.9, 0.3, under));
  float out_ = smoothstep(0.42, 0.6, cloud(p / 2.4 + 130.0));
  return vec4(c.rgb * mix(1.0, 0.86, under), c.a * mix(1.0, mix(0.22, 0.8, out_), under));
}

void main() {
  bool detailMode = uPart >= 0;
  float n = uZoom >= FINE_ZOOM ? 12.0 : 6.0;
  // Up close, in whole pixels of the map.
  vec2 p = detailMode ? (floor(vWorldPos * n) + 0.5) / n : vWorldPos;
  ivec2 tc = ivec2(floor(p));
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y))
    discard;
  vec2 at = alongRail(p);
  if (!detailMode && abs(at.x) > 0.5 * max(1.0, uRailThickness)) discard;

  if (vPlanned > 0.5) {
    vec3 ghost = uGhostOwnerID <= 0.0
      ? vec3(0.75)
      : (uGhostOwnerID == uLocalPlayerID
        ? uLocalRailColor
        : texture(uPalette, vec2((uGhostOwnerID + 0.5) / float(PALETTE_SIZE), 0.75)).rgb);
    vec4 c = uPart == 0 ? bed(at, n, false)
      : uPart == 1 ? rails(at, n, ghost, 1.0)
      : mapLine(at, ghost, 1.0);
    if (c.a <= 0.0) discard;
    fragColor = vec4(c.rgb, c.a * (uPart == 0 ? 0.35 : 0.6) * uRailAlpha * uRailFade);
    return;
  }

  // Up close every track lies there, in its own steel and wood. From further
  // away only the ones that matter now, in their country's colour: those of
  // the country under the cursor, all of them while a building is placed,
  // and mine, faintly, the rest of the time.
  uint owner = texelFetch(uTileTex, tc, 0).r & uint(OWNER_MASK);
  bool mine = owner != 0u && owner == uint(uLocalPlayerID);
  bool looked = uRevealAll > 0.5 || (owner != 0u && owner == uint(uHoverOwner + 0.5));
  float shown = looked ? 1.0 : mine ? max(uRestAlpha, uNear * 1.3) : uNear;
  bool joins = distance(p, uJoins.xy) < uJoins.z;
  if (shown <= 0.0 && !joins) discard;
  shown = min(shown, 1.0);

  if (uPart == 0) {
    bool wet = isBridge(p, at);
    vec4 c = bed(at, n, wet);
    if (uCovered && !wet) c = drowned(c, p);
    if (c.a <= 0.0) discard;
    float solid = joins ? 1.0 : wet ? min(1.0, shown * 1.5) : shown;
    fragColor = vec4(c.rgb, c.a * solid * uRailAlpha * uRailFade);
    return;
  }

  vec3 tint = owner == 0u
    ? vec3(0.75)
    : mine
      ? uLocalRailColor
      : texture(uPalette, vec2((float(owner) + 0.5) / float(PALETTE_SIZE), 0.75)).rgb;
  float tinted = looked ? (detailMode ? 0.6 : 1.0) : 0.0;
  // The owner's railroad cosmetic replaces that colour, for whoever looks at
  // its country and for its owner always.
  vec3 effectRGB;
  if ((mine || (owner != 0u && owner == uint(uHoverOwner + 0.5))) &&
      railroadEffectColor(int(owner), effectRGB)) {
    tint = effectRGB;
    tinted = 1.0;
  }
  // A track that a planned one would follow.
  if (joins) {
    tint = vec3(0.2, 0.85, 0.3);
    tinted = shown = 1.0;
  }

  vec4 c = detailMode ? rails(at, n, tint, tinted) : mapLine(at, tint, tinted);
  if (uCovered && detailMode && c.a > 0.0 && !isBridge(p, at)) c = drowned(c, p);
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb, c.a * shown * uRailAlpha * uRailFade);
}
