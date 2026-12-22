#version 300 es
precision highp float;
precision highp usampler2D;
precision highp sampler2DArray;

uniform usampler2D uTileTex;      // R16UI — tile state per cell
uniform sampler2D  uPalette;      // RGBA32F — player colors
uniform sampler2D  uPatternMeta;  // RGBA32F — 1D buffer, 1 px per owner. R=hasPattern, G=width, B=height, A=scale
uniform usampler2D uPatternData;  // R8UI    — 2D buffer, row per owner, bytes for bitmask
uniform sampler2DArray uSkinAtlas; // RGBA8 — per-skin PNG layer, tiled via REPEAT wrap
uniform usampler2D uSkinLayer;    // R8UI — 1D buffer, 1 px per owner. 0=no skin, otherwise layer+1
uniform usampler2D uSkinAnchor;   // RG16UI — 1D buffer, anchor tile (cx, cy) per owner. (0,0) = world origin
uniform int uShowPatterns;
uniform int uIsTeamMode;          // 1 = teams (tint skin by team color), 0 = FFA (raw skin colors)
const float SKIN_DIM = 1024.0;    // atlas cell size in tiles — must match SkinAtlasArray.SKIN_DIM

uniform vec2 uMapSize;
uniform int uAltView;
uniform float uStaleNukeBase;
uniform float uStaleNukeVariation;
uniform float uStaleNukeAlpha;
uniform vec3 uStaleNukeColor;
uniform sampler2D uHeatTex;        // R8 — 1 where a bomb just fell, 0 once cold
uniform float uSeconds;
uniform uint uHighlightOwner;      // 0 = no highlight; otherwise smallID of hovered owner
uniform float uHighlightBrighten;  // hover contrast boost strength; 0 = disabled
uniform sampler2D uDefenseCoverageTex; // R8 — 1.0 = tile defended by same-owner post
uniform float uDefenseDarken;      // multiplier applied to fill on defended tiles
uniform sampler2D uBorderTex;      // RGBA8 — border flags; R > 0.25 = border tile
uniform float uSaturation;         // 1 = full color, 0 = grayscale
uniform float uTerritoryAlpha;     // absolute fill opacity; 1 = fully opaque
uniform sampler2D uAffiliation;    // RGBA8 — alt-view relation colors (row 0)
uniform float uAltFillAlpha;       // alt-view translucent fill opacity

uniform sampler2D uPaint;         // the painted map, alpha = how cold (paint.frag.glsl)

#include_season

in vec2 vWorldPos;
out vec4 fragColor;

#include_ramp

float hash(vec2 p) {
  return fract(sin(dot(mod(p, 289.0), vec2(12.9898, 78.233))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// Where a bomb fell: ash in the map's own pixels, split by cracks. They glow
// while the ground is hot and go out one after the other; cold, only a few
// embers are left to breathe in the dark.
vec3 burntLand(float heat) {
  float px = fwidth(vWorldPos.x) < 0.4 ? 0.5 : 1.0;
  vec2 w = floor(vWorldPos / px) * px;
  float grain = hash(w * 2.0);
  // Turned and bent, so that nothing lines up with the map's rows.
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * w;
  q += 5.0 * (vec2(noise(q * 0.11), noise(q * 0.11 + 31.0)) - 0.5);
  float soil = noise(q * 0.13) * 0.6 + noise(q * 0.43) * 0.4;
  float shade = floor((soil * 0.95 + grain * 0.16) * 7.0) / 7.0;
  vec3 c = (uStaleNukeColor + uStaleNukeBase + grain * uStaleNukeVariation) *
           (0.42 + 1.3 * shade);
  // Pale ash gathers in the hollows, soot everywhere else.
  if (soil > 0.62 && grain > 0.45) c = mix(c, vec3(0.6, 0.54, 0.55), 0.28);
  // Fresh from the fire, the ground itself still glows, in patches.
  float live = heat * 1.5 - 0.8 - soil * 0.6 + grain * 0.14;
  if (live > 0.0) c = fireStep(clamp(0.86 - live * 0.62, 0.52, 0.86));

  // Two sets of cracks: the great ones, and a web of small ones between.
  float great = abs(noise(q * 0.12 + 57.0) - 0.5);
  float small = abs(noise(q * 0.31 + 11.0) - 0.5) * 2.2;
  float gap = min(great, small);
  float wide = 0.012 + 0.03 * heat;
  if (gap < wide) {
    // Each part of the land cools at its own pace.
    float left = heat * 1.35 - noise(q * 0.045 + 90.0) * 0.55 - gap / wide * 0.22;
    left += 0.07 * sin(uSeconds * 1.7 + noise(q * 0.08) * 20.0) * heat;
    c = left > 0.0 ? fireStep(clamp(0.84 - left * 0.72, 0.1, 0.84)) : c * 0.42;
  }
  float ember = hash(w * 2.0 + 71.0);
  if (ember > 0.99 - heat * 0.03) {
    float breath = 0.5 + 0.5 * sin(uSeconds * (0.6 + 2.0 * grain) + grain * 40.0);
    if (breath > 0.6) c = fireStep(0.74 - 0.4 * (breath - 0.6) - 0.35 * heat);
  }
  return c;
}

void main() {
  ivec2 tc = ivec2(floor(vWorldPos));
  if (tc.x < 0 || tc.y < 0 || tc.x >= int(uMapSize.x) || tc.y >= int(uMapSize.y))
    discard;

  uint raw = texelFetch(uTileTex, tc, 0).r;
  uint owner = raw & uint(OWNER_MASK);
  bool fallout = (raw & (1u << FALLOUT_BIT)) != 0u;

  if (owner == 0u && !fallout) discard;

  // --- Stale-nuke ground (any fallout tile, owned or not) ---
  // Renders for owned tiles too so the player's territory color can't bleed
  // through dim/transparent spots in the fallout bloom above.
  if (fallout) {
    float heat = texelFetch(uHeatTex, tc, 0).r;
    fragColor = vec4(burntLand(heat), uStaleNukeAlpha);
    return;
  }

  // Alt-view: translucent fill in the owner's relation color (matches the
  // border color BorderStampPass draws in alt-view).
  if (uAltView != 0) {
    vec3 rel = texelFetch(uAffiliation, ivec2(int(owner), 0), 0).rgb;
    fragColor = vec4(rel, uAltFillAlpha);
    return;
  }

  // --- Territory fill (owned, not fallout) ---
  float u = (float(owner) + 0.5) / float(PALETTE_SIZE);
  vec4 color = texture(uPalette, vec2(u, 0.25));

  // uShowPatterns gates both skins and patterns — they're the same
  // "decorate the territory fill" feature from the user's perspective.
  uint skinLayerPlus1 =
    uShowPatterns == 1
      ? texelFetch(uSkinLayer, ivec2(int(owner), 0), 0).r
      : 0u;
  if (skinLayerPlus1 > 0u) {
    // Skin overrides pattern entirely (mutually exclusive). The image is a
    // single stamp centered at the player's spawn tile — UVs outside [0,1]
    // are treated as transparent so tiles beyond the image bounds fall back
    // to the regular palette color. (0,0) anchor sentinel = world origin.
    uvec2 anchor = texelFetch(uSkinAnchor, ivec2(int(owner), 0), 0).rg;
    vec2 anchorOffset = (anchor == uvec2(0u)) ? vec2(0.0) : vec2(anchor);

    vec2 skinUV = (vec2(tc) - anchorOffset) / vec2(SKIN_DIM) + vec2(0.5);
    vec4 skin = texture(uSkinAtlas, vec3(skinUV, float(skinLayerPlus1) - 1.0));
    bool inBounds =
      skinUV.x >= 0.0 && skinUV.x <= 1.0 &&
      skinUV.y >= 0.0 && skinUV.y <= 1.0;
    float skinAlpha = inBounds ? skin.a : 0.0;
    // Transparent (or out-of-bounds) pixels fall through to the player color;
    // opaque pixels show the skin (tinted by team color in team games).
    vec3 skinColor = (uIsTeamMode == 1) ? color.rgb * skin.rgb : skin.rgb;
    color.rgb = mix(color.rgb, skinColor, skinAlpha);
  } else if (uShowPatterns == 1) {
    vec4 meta = texelFetch(uPatternMeta, ivec2(int(owner), 0), 0);
    if (meta.r > 0.0) {
      int pWidth = int(meta.g);
      int pHeight = int(meta.b);
      int pScale = int(meta.a);

      int px = tc.x >> pScale;
      int py = tc.y >> pScale;
      int mx = ((px % pWidth) + pWidth) % pWidth;
      int my = ((py % pHeight) + pHeight) % pHeight;
      int bitIndex = my * pWidth + mx;
      int byteIndex = bitIndex >> 3;

      uint patternByte = texelFetch(uPatternData, ivec2(byteIndex, int(owner)), 0).r;
      bool isPrimary = (patternByte & (1u << uint(bitIndex & 7))) == 0u;

      if (!isPrimary) {
        color = texture(uPalette, vec2(u, 0.75));
      }
    }
  }

  // Hover highlight: boost contrast on the hovered player's tiles, pushing
  // channels away from mid-gray. uHighlightBrighten is the strength; 0 disables.
  if (uHighlightOwner != 0u && owner == uHighlightOwner && uHighlightBrighten > 0.0) {
    float contrast = 1.0 + uHighlightBrighten;
    color.rgb = clamp((color.rgb - 0.5) * contrast + 0.5, 0.0, 1.0);
  }

  // Defense bonus: darken the fill on interior tiles defended by a same-owner
  // post. Border tiles are skipped — they get the checkerboard overlay from
  // BorderStampPass instead. Coverage is tested first so the (rarer) defended
  // tiles are the only ones that pay for the extra border fetch (&& short-
  // circuits in GLSL ES 3.00; texelFetch is derivative-free so this is safe).
  if (texelFetch(uDefenseCoverageTex, tc, 0).r > 0.5 &&
      texelFetch(uBorderTex, tc, 0).r <= 0.25) {
    color.rgb *= uDefenseDarken;
  }

  // Adjust how saturated the fill is by blending toward its luminance.
  if (uSaturation != 1.0) {
    float luma = dot(color.rgb, vec3(0.299, 0.587, 0.114));
    color.rgb = mix(vec3(luma), color.rgb, uSaturation);
  }

  color.a = uTerritoryAlpha;
  // Where snow lies, more of the ground shows.
  float north = northOf(vWorldPos.y);
  if (abs(north) > 22.0) {
    float cold = (texelFetch(uPaint, tc, 0).a * 255.0 - 128.0) / 125.0;
    if (cold > snowLineAt(north)) color.a *= 0.74;
  }

  fragColor = color;
}
