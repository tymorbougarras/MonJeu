#version 300 es
precision highp float;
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
uniform float uRailDetailZoom;
uniform float uRailAlpha;
uniform float uRailFade;             // Zoom-based fade multiplier (0..1)
uniform float uRailThickness;        // Track width multiplier (1 = default)
uniform float uGhostOwnerID;         // Player smallID for ghost rail color
uniform float uLocalPlayerID;        // Local player smallID (0 = none)
uniform vec3 uLocalRailColor;        // Rail color for the local player's rails
uniform float uHoverOwner;           // Hovered territory's owner smallID (0 = none)
uniform float uRevealAll;            // 1 while placing or picking a building: every rail shows
uniform float uRestAlpha;            // How much of the local player's rails shows the rest of the time
uniform float uNear;                 // 0..1: how much of every track shows up close
uniform vec3 uJoins;                 // x, y, radius: the tracks a planned one would join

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

const vec3 BALLAST = vec3(0.36, 0.33, 0.31);
const vec3 SLEEPER = vec3(0.27, 0.19, 0.14);
const vec3 STEEL = vec3(0.72, 0.73, 0.76);
const vec3 GIRDER = vec3(0.70, 0.27, 0.25);

// The track up close, in pixels of a quarter or an eighth of a tile: two
// rails on their sleepers, in gravel. `tint` colours the rails.
vec4 track(vec2 at, float n, vec3 tint, float tinted) {
  float d = abs(at.x) / uRailThickness;
  int k = int(floor(at.y * n));
  if (d > 0.5) return vec4(0.0);
  // Old steel, unless someone looks at it.
  vec3 steel = mix(STEEL * 0.8, tint, tinted);
  if (n < 8.0) {
    if (d > 0.25) return vec4(steel, 1.0);
    return vec4((k & 1) == 0 ? SLEEPER : BALLAST, 0.92);
  }
  if (d > 0.25 && d < 0.375) {
    // Worn bright by the wheels, a little less in places.
    float worn = ((k + (k >> 5) * 3) & 15) == 0 ? 0.86 : 1.0;
    return vec4(steel * worn * (at.x < 0.0 ? 1.08 : 0.92), 1.0);
  }
  if ((k & 3) < 2) return vec4(SLEEPER * ((k & 1) == 0 ? 1.15 : 0.9), 0.95);
  float stone = float(((k >> 2) * 7 + k * 5 + int(floor(at.x * 8.0)) * 3) & 3) * 0.05;
  return vec4(BALLAST + stone, d > 0.4 ? 0.6 : 0.88);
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

// A bridge: a red girder on either side of the track, with its posts, and its
// shadow on the water.
vec4 bridge(vec2 at, float n) {
  float d = abs(at.x);
  if (d > 0.5 && d < 0.75) {
    bool post = (int(floor(at.y * n)) & 3) == 0;
    return vec4(GIRDER * (post ? 1.25 : at.x < 0.0 ? 1.0 : 0.78), 1.0);
  }
  if (at.x > 0.0 && d >= 0.75 && d < 1.0) return vec4(0.05, 0.12, 0.2, 0.3);
  return vec4(0.0);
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

void main() {
  bool detailMode = uZoom >= uRailDetailZoom;
  float n = uZoom >= 9.0 ? 8.0 : 4.0;
  // Up close, in whole pixels of the map.
  vec2 p = detailMode ? (floor(vWorldPos * n) + 0.5) / n : vWorldPos;
  ivec2 tc = ivec2(floor(p));
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y))
    discard;
  vec2 at = alongRail(p);
  // Beside the track, there is only something to see on the water.
  bool beside = abs(at.x) > 0.5 * max(1.0, uRailThickness);
  if (beside && !(detailMode && isWater(tc))) discard;

  if (vPlanned > 0.5) {
    vec3 ghost = uGhostOwnerID <= 0.0
      ? vec3(0.75)
      : (uGhostOwnerID == uLocalPlayerID
        ? uLocalRailColor
        : texture(uPalette, vec2((uGhostOwnerID + 0.5) / float(PALETTE_SIZE), 0.75)).rgb);
    vec4 c = detailMode ? track(at, n, ghost, 1.0) : mapLine(at, ghost, 1.0);
    if (c.a <= 0.0) discard;
    fragColor = vec4(c.rgb, c.a * 0.5 * uRailAlpha * uRailFade);
    return;
  }
  if (beside) {
    vec4 c = bridge(at, n);
    if (c.a <= 0.0) discard;
    fragColor = vec4(c.rgb, c.a * max(uNear * 1.3, uRevealAll) * uRailFade);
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

  vec4 c = detailMode ? track(at, n, tint, tinted) : mapLine(at, tint, tinted);
  if (detailMode && c.a < 0.95 && isWater(tc)) {
    c = vec4(mix(BALLAST * 0.8, c.rgb, c.a), 1.0);
  }
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb, c.a * shown * uRailAlpha * uRailFade);
}
