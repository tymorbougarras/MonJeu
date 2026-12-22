#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D uRailroadTex;     // R8UI — rail type per tile (0=none, 1-6)
uniform usampler2D uGhostRailTex;    // R8UI — ghost rail type per tile (0=none, 1-6)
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
uniform float uHasGhost;             // 1 while uGhostRailTex holds anything
uniform float uRestAlpha;            // How much of the local player's rails shows the rest of the time
uniform float uNear;                 // 0..1: how much of every track shows up close

in vec2 vWorldPos;
out vec4 fragColor;

// Where p (0..1 in its tile) is from the middle of a rail of type rt: how far
// beside it, and how far along it (0..1). Corners are quarters of a circle.
vec2 alongRail(uint rt, vec2 p) {
  if (rt == 1u) return vec2(p.x - 0.5, p.y);
  if (rt == 2u) return vec2(p.y - 0.5, p.x);
  vec2 centre = vec2((rt == 3u || rt == 5u) ? 0.0 : 1.0,
                     (rt == 3u || rt == 4u) ? 0.0 : 1.0);
  vec2 q = abs(p - centre);
  return vec2(length(q) - 0.5, atan(q.y, q.x) / 1.5708);
}

bool isRail(uint rt) { return rt >= 1u && rt <= 6u; }

bool isWater(ivec2 t) {
  return (texelFetch(uTerrainTex, t, 0).r & 0x80u) == 0u;
}

const vec3 BALLAST = vec3(0.36, 0.33, 0.31);
const vec3 SLEEPER = vec3(0.27, 0.19, 0.14);
const vec3 STEEL = vec3(0.72, 0.73, 0.76);
const vec3 GIRDER = vec3(0.70, 0.27, 0.25);

// The track up close, in pixels of a quarter or an eighth of a tile: two
// rails on their sleepers, in gravel. `tint` colours the rails.
vec4 track(uint rt, vec2 f, vec3 tint, float tinted, ivec2 tc) {
  float n = uZoom >= 9.0 ? 8.0 : 4.0;
  vec2 at = alongRail(rt, (floor(f * n) + 0.5) / n);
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
    float worn = ((tc.x * 5 + tc.y * 3 + k) & 7) == 0 ? 0.86 : 1.0;
    return vec4(steel * worn * (at.x < 0.0 ? 1.08 : 0.92), 1.0);
  }
  if ((k & 3) < 2) return vec4(SLEEPER * ((k & 1) == 0 ? 1.15 : 0.9), 0.95);
  float stone = float((tc.x * 7 + tc.y * 13 + k * 5 + int(d * 8.0) * 3) & 3) * 0.05;
  return vec4(BALLAST + stone, d > 0.4 ? 0.6 : 0.88);
}

// From further away, what maps draw for a railway: a dark line with light
// dashes. Wide enough to be seen, thin enough to leave the land alone.
vec4 mapLine(uint rt, vec2 f, vec3 tint, float tinted, ivec2 tc) {
  float px = 1.0 / uZoom;
  float d = abs(alongRail(rt, f).x);
  float wide = 0.5 * min(0.95, max(0.3, 1.5 * px)) * uRailThickness;
  float line = 1.0 - smoothstep(wide - 0.5 * px, wide + 0.5 * px, d);
  bool dash = (((tc.x + tc.y) >> 1) & 1) == 0;
  vec3 c = dash ? mix(vec3(0.86, 0.84, 0.8), tint, tinted) : mix(vec3(0.2, 0.17, 0.18), tint * 0.45, tinted);
  return vec4(c, line);
}

// A bridge: a red girder on either side of the track, with its posts, and its
// shadow on the water. It is wider than its tile: the ones around look too.
vec4 bridge(ivec2 tc, vec2 f) {
  for (int k = 0; k < 5; k++) {
    ivec2 o = k == 0 ? ivec2(0) : k == 1 ? ivec2(1, 0) : k == 2 ? ivec2(-1, 0) : k == 3 ? ivec2(0, 1) : ivec2(0, -1);
    ivec2 t = tc + o;
    if (t.x < 0 || t.y < 0 || t.x >= int(uMapSize.x) || t.y >= int(uMapSize.y)) continue;
    uint rt = texelFetch(uRailroadTex, t, 0).r;
    if (!isRail(rt) || (k > 0 && !isWater(t))) continue;
    float n = uZoom >= 9.0 ? 8.0 : 4.0;
    vec2 p = (floor(f * n) + 0.5) / n - vec2(o);
    if (rt <= 2u && (rt == 1u ? (p.y < 0.0 || p.y > 1.0) : (p.x < 0.0 || p.x > 1.0))) continue;
    vec2 at = alongRail(rt, p);
    float d = abs(at.x);
    if (d > 0.5 && d < 0.75) {
      bool post = (int(floor(at.y * n)) & 3) == 0;
      return vec4(GIRDER * (post ? 1.25 : at.x < 0.0 ? 1.0 : 0.78), 1.0);
    }
    if (at.x > 0.0 && d >= 0.75 && d < 1.0) return vec4(0.05, 0.12, 0.2, 0.3);
  }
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
  ivec2 tc = ivec2(floor(vWorldPos));
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y))
    discard;

  uint railType = texelFetch(uRailroadTex, tc, 0).r;
  uint ghostRailType =
    uHasGhost > 0.5 ? texelFetch(uGhostRailTex, tc, 0).r : 0u;
  vec2 f = fract(vWorldPos);
  bool detailMode = uZoom >= uRailDetailZoom;
  uint owner = texelFetch(uTileTex, tc, 0).r & uint(OWNER_MASK);

  if (!isRail(railType)) {
    if (isRail(ghostRailType)) {
      vec3 ghost = uGhostOwnerID <= 0.0
        ? vec3(0.75)
        : (uGhostOwnerID == uLocalPlayerID
          ? uLocalRailColor
          : texture(uPalette, vec2((uGhostOwnerID + 0.5) / float(PALETTE_SIZE), 0.75)).rgb);
      vec4 c = detailMode ? track(ghostRailType, f, ghost, 1.0, tc) : mapLine(ghostRailType, f, ghost, 1.0, tc);
      fragColor = vec4(c.rgb, c.a * 0.5 * uRailAlpha * uRailFade);
      return;
    }
    // A pixel of land without a rail stops here.
    if (!detailMode || !isWater(tc)) discard;
    vec4 c = bridge(tc, f);
    fragColor = vec4(c.rgb, c.a * max(uNear * 1.3, uRevealAll) * uRailFade);
    return;
  }

  // Up close every track lies there, in its own steel and wood. From further
  // away only the ones that matter now, in their country's colour: those of
  // the country under the cursor, all of them while a building is placed,
  // and mine, faintly, the rest of the time.
  bool mine = owner != 0u && owner == uint(uLocalPlayerID);
  bool looked = uRevealAll > 0.5 || (owner != 0u && owner == uint(uHoverOwner + 0.5));
  float shown = looked ? 1.0 : mine ? max(uRestAlpha, uNear * 1.3) : uNear;
  if (shown <= 0.0) discard;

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
  if (ghostRailType == 7u) {
    tint = vec3(0.2, 0.85, 0.3);
    tinted = shown = 1.0;
  }

  vec4 c = detailMode ? track(railType, f, tint, tinted, tc) : mapLine(railType, f, tint, tinted, tc);
  if (detailMode && c.a < 0.95 && isWater(tc)) {
    vec4 under = bridge(tc, f);
    if (c.a <= 0.0) c = under;
    else c = vec4(mix(BALLAST * 0.8, c.rgb, c.a), 1.0);
  }
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb, c.a * shown * uRailAlpha * uRailFade);
}
