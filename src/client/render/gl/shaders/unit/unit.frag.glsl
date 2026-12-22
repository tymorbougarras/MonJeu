#version 300 es
precision highp float;

uniform float uShadow; // 1 = draw the unit's cast shadow only
uniform sampler2D uPalette;
uniform sampler2D uAtlas;         // RG8: material, light (unit_atlas.py)
uniform sampler2D uAffiliation;   // 256×2 RGBA8 — row 1 = unit affiliation
uniform sampler2D uEffect;        // RGBA32F — shared effect palette, keyed by
                                  //   ownerID. The warship block starts at row
                                  //   WARSHIP_EFFECT_ROW_BASE and the train
                                  //   block at TRAIN_EFFECT_ROW_BASE; same
                                  //   layout as trail/structure.frag.glsl (row r =
                                  //   color r's rgb; row 0.a = count,
                                  //   1.a = styleId, 2.a = scalar0,
                                  //   3.a = scalar1)
uniform float uTime;              // seconds, for animated effect styles
uniform float uTick;
uniform float uFlickerSpeed;
uniform vec3  uAngryColor;
uniform int   uAltView;
uniform vec3  uSelfColor;         // affiliation self/ally colors (alt-view trade ships)
uniform vec3  uAllyColor;
uniform vec3  uGlowColor;
uniform float uGlowStrength;
uniform float uGlowInner;
uniform float uUntargetableAlpha;

in vec2  vQuadPos;
in vec2  vCellUV;
in vec2  vWorldPos;
flat in ivec2 vCell;
flat in float vSide;
flat in float vAtlasCol;
flat in float vOwnerID;
flat in float vFlags;
flat in float vHash;
flat in float vGlow;

out vec4 fragColor;

// Red → orange → yellow → white: what burns on a missile.
const vec3 HOT[4] = vec3[4](
  vec3(0.93, 0.24, 0.12),
  vec3(1.0, 0.55, 0.12),
  vec3(1.0, 0.85, 0.3),
  vec3(1.0, 0.98, 0.88)
);

// Materials, in the order of unit_atlas.py's MATERIALS (0 = nothing).
const int INK = 1;
const int SIDE = 2;
const int MAIN = 3;
const int HOT_BAND = 8;
const int LAMP = 9;
const int FLAME = 10;
const int PROP = 11;
const vec3 PLAIN[13] = vec3[13](
  vec3(0.0),               // nothing
  vec3(0.0),               // ink: from the owner's border colour
  vec3(0.0),               // side: the owner's border colour
  vec3(0.0),               // main: the owner's territory colour
  vec3(0.67, 0.69, 0.73),  // steel
  vec3(0.34, 0.36, 0.41),  // deck
  vec3(0.96, 0.91, 0.81),  // cream
  vec3(0.23, 0.34, 0.49),  // glass
  vec3(1.0),               // hot: cycles
  vec3(1.0, 0.94, 0.67),   // lamp: blinks
  vec3(1.0, 0.59, 0.2),    // flame: flickers
  vec3(0.8, 0.83, 0.88),   // propeller: spins
  vec3(0.71, 0.52, 0.33)   // wood
);

bool flagged(int flag) {
  return abs(vFlags - float(flag)) < 0.1;
}

// Material and light of the picture's pixel under `uv`; 0 outside it.
vec2 atlas(vec2 uv) {
  if (uv.x < 0.0 || uv.x >= 1.0 || uv.y < 0.0 || uv.y >= 1.0) return vec2(0.0);
  return texelFetch(uAtlas, vCell + ivec2(uv * vSide), 0).rg;
}

// The owner's sprite cosmetic color, if equipped, from the effect-palette
// block starting at row rowBase (the warship or train block). Returns false
// when the owner has no effect in that block (count 0).
//
// `coord` positions the gradient: with iconSpace the caller passes the sprite
// diagonal in 0..1 (the palette spans the sprite once, sliding one cycle every
// colorSize · count / movementSpeed seconds — structure.frag.glsl semantics);
// otherwise it passes the world diagonal x + y (colorSize = band width in
// tiles, movementSpeed = tiles/sec — trail.frag.glsl semantics).
bool spriteEffectColor(int rowBase, int owner, float coord, bool iconSpace, out vec3 color) {
  int count = int(texelFetch(uEffect, ivec2(owner, rowBase), 0).a + 0.5);
  if (count <= 0) return false;
  if (count == 1) {
    // Single color — flat recolor.
    color = texelFetch(uEffect, ivec2(owner, rowBase), 0).rgb;
  } else if (int(texelFetch(uEffect, ivec2(owner, rowBase + 1), 0).a + 0.5) == 1) {
    // transition — one color at a time, cross-fading through the list.
    // frequency = color changes per second.
    float frequency = texelFetch(uEffect, ivec2(owner, rowBase + 2), 0).a;
    float t = uTime * frequency;
    int i = int(t) % count;
    int j = (i + 1) % count;
    vec3 a = texelFetch(uEffect, ivec2(owner, rowBase + i), 0).rgb;
    vec3 b = texelFetch(uEffect, ivec2(owner, rowBase + j), 0).rgb;
    color = mix(a, b, fract(t));
  } else {
    // gradient — cyclic palette along `coord` (see above), scrolling over
    // time.
    float colorSize = max(texelFetch(uEffect, ivec2(owner, rowBase + 2), 0).a, 0.001);
    float movementSpeed = texelFetch(uEffect, ivec2(owner, rowBase + 3), 0).a;
    float cycle = colorSize * float(count);
    float c = iconSpace ? coord : coord / cycle;
    float phase = fract(c - uTime * movementSpeed / cycle);
    float f = phase * float(count);
    int i = int(f) % count;
    int j = (i + 1) % count;
    vec3 a = texelFetch(uEffect, ivec2(owner, rowBase + i), 0).rgb;
    vec3 b = texelFetch(uEffect, ivec2(owner, rowBase + j), 0).rgb;
    color = mix(a, b, fract(f));
  }
  return true;
}

// One pixel of the unit, in its owner's colours, under the light it was
// photographed in: violet shade, white sun.
vec4 paint(vec2 texel, vec3 hull, vec3 flank, float beat) {
  int m = int(texel.r * 255.0 / 16.0 + 0.5);
  if (m == 0) return vec4(0.0);
  vec3 c = PLAIN[m];
  if (m == INK) return vec4(flank * 0.3, 1.0);
  if (m == SIDE) c = flank;
  else if (m == MAIN) c = hull;
  else if (m == HOT_BAND) c = HOT[int(beat) % 4];
  else if (m == LAMP) c = mix(c * 0.45, c, step(0.5, fract(uTime * 0.9 + vHash)));
  else if (m == FLAME) c = HOT[1 + int(uTime * 14.0 + vHash * 8.0) % 3];
  else if (m == PROP) return vec4(c, 0.35 + 0.4 * step(0.5, fract(uTime * 9.0 + vHash)));
  float k = texel.g;
  c = k <= 0.5 ? c * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), k * 2.0)
               : mix(c, vec3(1.0), (k - 0.5) * 1.1);
  return vec4(c, 1.0);
}

void main() {
  // Untargetable nukes render translucent so players know SAMs can't hit them
  float alphaMul = flagged(FLAG_FLICKER_UNTARGETABLE) ? uUntargetableAlpha : 1.0;

  // SovNation 3D: the shadow pass draws each unit's silhouette, offset by
  // its height (see the vertex shader), as a soft dark stain on the map.
  if (uShadow > 0.5) {
    if (atlas(vCellUV).r == 0.0) discard;
    fragColor = vec4(0.04, 0.03, 0.07, 0.34 * alphaMul);
    return;
  }

  // Player color lookup from palette
  float u = (vOwnerID + 0.5) / float(PALETTE_SIZE);
  vec3 hull = texture(uPalette, vec2(u, 0.25)).rgb;
  vec3 flank = texture(uPalette, vec2(u, 0.75)).rgb;

  // warship cosmetic: recolor the hull with the owner's effect (raw catalog
  // colors, like trails). The sides keep the player color so ownership stays
  // readable, and combat signals win (angry red, retreat blink).
  if (abs(vAtlasCol - float(WARSHIP_COL)) < 0.1) {
    vec3 effectRGB;
    float dn = (vCellUV.x + vCellUV.y) * 0.5; // sprite diagonal, 0..1
    if (spriteEffectColor(WARSHIP_EFFECT_ROW_BASE, int(vOwnerID + 0.5), dn, true, effectRGB)) {
      hull = effectRGB;
    }
  }
  // train cosmetic: the last three columns. World-space gradient (like trails
  // and the railroad effect), so that it runs along the whole train.
  if (vAtlasCol > float(TRAIN_FIRST_COL) - 0.1) {
    vec3 effectRGB;
    float diag = vWorldPos.x + vWorldPos.y;
    if (spriteEffectColor(TRAIN_EFFECT_ROW_BASE, int(vOwnerID + 0.5), diag, false, effectRGB)) {
      hull = effectRGB;
      flank = effectRGB * 0.6;
    }
  }
  if (flagged(FLAG_ANGRY)) {
    hull = uAngryColor;
  } else if (flagged(FLAG_RETREATING)) {
    // Fleeing to port: the hull goes dark and back.
    hull *= step(0.5, fract(uTick * 0.07)) > 0.5 ? 0.12 : 1.0;
  }

  // Four samples a screen pixel, so that the picture keeps even pixels at any
  // zoom: art pixels are rarely a whole number of screen pixels.
  float beat = uTick * uFlickerSpeed * 4.0 + vHash * 4.0;
  vec2 px = vec2(dFdx(vCellUV.x), dFdy(vCellUV.y)) * 0.25;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    vec4 p = paint(atlas(vCellUV + o * px), hull, flank, beat);
    sum += vec4(p.rgb * p.a, p.a);
  }
  float alpha = sum.a * 0.25;

  if (alpha < 0.01) {
    // Around the big bombs, a halo in the map's own pixels: rings of dots
    // that thin out.
    if (vGlow > 0.0 && uAltView == 0) {
      vec2 cell = floor(vQuadPos * float(GLOW_CELLS));
      float d = length((cell + 0.5) / float(GLOW_CELLS) - 0.5) * 2.0;
      float pulse = 0.8 + 0.2 * step(0.5, fract(uTime * 1.6 + vHash));
      float g = (1.0 - smoothstep(uGlowInner * pulse, pulse, d)) * uGlowStrength;
      const float BAYER[16] = float[16](
        0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0,
        3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0
      );
      ivec2 q = ivec2(cell) & 3;
      if (g * 16.0 > BAYER[q.y * 4 + q.x] + 0.5) {
        vec3 c = mix(HOT[1], uGlowColor, step(d, 0.55));
        fragColor = vec4(c, (0.22 + 0.4 * g) * alphaMul);
        return;
      }
    }
    discard;
  }
  vec3 color = sum.rgb / sum.a;

  // Alt-view: solid affiliation color
  if (uAltView != 0) {
    // Trade ships: green if self is on either end, yellow if an ally is
    color = flagged(FLAG_TRADE_SELF) ? uSelfColor
      : flagged(FLAG_TRADE_FRIENDLY) ? uAllyColor
      : texelFetch(uAffiliation, ivec2(int(vOwnerID), 1), 0).rgb;
  } else if (flagged(FLAG_OUT_OF_SERVICE)) {
    // No planes, no landing: lights out.
    color = mix(color, vec3(dot(color, vec3(0.3, 0.5, 0.2))), 0.55) * 0.42;
  } else if (flagged(FLAG_SUBMERGED)) {
    color = mix(color, vec3(0.16, 0.32, 0.46), 0.5);
    alphaMul = 0.6;
  }
  fragColor = vec4(color, alpha * alphaMul);
}
