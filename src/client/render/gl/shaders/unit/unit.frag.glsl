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
flat in float vGone;
flat in vec2 vAxis;
flat in float vWear;
flat in float vScars;
#ifdef HEELS
flat in vec2 vBend;
flat in float vLean;
#endif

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
const int SPARK = 13;
const vec3 PLAIN[14] = vec3[14](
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
  vec3(0.71, 0.52, 0.33),  // wood
  vec3(0.48, 0.82, 1.0)    // spark: crackles
);

bool flagged(int flag) {
  return abs(vFlags - float(flag)) < 0.1;
}

// Material and light of the picture's pixel under `uv`; 0 outside it.
vec2 atlas(vec2 uv) {
#ifdef HEELS
  // Turned a little further than its picture was taken, pixel by pixel: they
  // stay square. A hull that leans is seen narrower.
  vec2 c = (floor(uv * vSide) + 0.5) / vSide - 0.5;
  vec2 right = vec2(-vAxis.y, vAxis.x);
  c += right * dot(c, right) * abs(vLean) * 0.14;
  uv = vec2(c.x * vBend.x + c.y * vBend.y, c.y * vBend.x - c.x * vBend.y) + 0.5;
#endif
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
  else if (m == SPARK) {
    // Each pixel at its own moment.
    float at = fract(texel.g * 37.0 + floor(uTime * 12.0) * 0.618 + vHash);
    return vec4(at < 0.35 ? vec3(1.0) : at < 0.8 ? c : c * 0.55, 1.0);
  }
  else if (m == PROP) return vec4(c, 0.35 + 0.4 * step(0.5, fract(uTime * 9.0 + vHash)));
  float k = texel.g;
  c = k <= 0.5 ? c * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), k * 2.0)
               : mix(c, vec3(1.0), (k - 0.5) * 1.1);
  return vec4(c, 1.0);
}

float speck(vec2 at) {
  return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
}

// What the hits have left on a ship's own pixels: soot, then holes with a torn
// edge that catches the light, and that glow while it is in ruins. They are
// placed on the ship itself, and turn with it.
vec3 scarred(vec3 c, vec2 uv) {
  vec2 p = uv - 0.5;
  vec2 q = vec2(dot(p, vAxis), dot(p, vec2(-vAxis.y, vAxis.x)));
  vec2 cell = floor(q * vSide);
  float seed = vScars * 5.0 + vAtlasCol * 3.0 + vOwnerID;
  float torn = speck(cell + seed);
  // Soot, thicker toward the stern: the smoke is blown there.
  if (torn < 0.07 * vWear + 0.1 * step(q.x, 0.0)) c *= 0.74;
  vec3 bare = c;
  int hits = int(vWear) * 2;
  for (int i = 0; i < hits; i++) {
    float n = seed + float(i) * 7.0;
    vec2 hit = vec2(speck(vec2(n, 1.0)) - 0.5, speck(vec2(n, 2.0)) - 0.5) * vec2(0.72, 0.2);
    float wide = (0.022 + 0.03 * speck(vec2(n, 3.0))) * (0.8 + 0.2 * vWear);
    // Longer one way than the other, each in its own direction.
    float turn = 6.2832 * speck(vec2(n, 4.0));
    vec2 off = q - hit;
    vec2 along = vec2(cos(turn), sin(turn));
    float d = length(vec2(dot(off, along) * 0.62, dot(off, vec2(-along.y, along.x)))) / wide
      + (torn - 0.5) * 0.6;
    if (d < 0.6) {
      // The hole: dark, or fire under the deck.
      bool lit = vWear > 2.5 ? i % 2 == 0 : vWear > 1.5 && i == 0;
      c = lit && torn > 0.3 ? HOT[int(uTime * 7.0 + torn * 9.0) % 3] * 0.95
                            : mix(vec3(0.1, 0.075, 0.11), bare, 0.12);
    } else if (d < 0.85 && dot(p - hit.x * vAxis - hit.y * vec2(-vAxis.y, vAxis.x), vec2(0.7)) > 0.0) {
      c = min(bare * 1.2 + 0.07, vec3(1.0));
    } else if (torn > (d - 0.7) * 1.1) {
      c = min(c, bare * 0.55);
    }
  }
  return c;
}

// A ship in its last moments, on its picture's own pixels. The sea takes it
// from the break outward (or, whole, from the bow back): what it has taken is
// seen through the water, and foam runs along the line. The bow rears up and
// shows its burning decks, the stern rolls over and shows its keel. A great
// ship is thrown out of the water first, and snaps as it falls back.
vec3 burning(float seed) {
  return HOT[int(uTime * 12.0 + seed * 7.0) % 3];
}

vec4 keel(float along, float u, float torn) {
  vec3 c = mix(vec3(0.5, 0.13, 0.13), vec3(0.74, 0.25, 0.2), step(0.62, u));
  c = u < 0.2 ? vec3(0.27, 0.07, 0.1) : c;
  if (torn > 0.86) c *= 0.75;                             // rust
  if (along > 0.44 && abs(abs(u - 0.5) - 0.2) < 0.08) c = vec3(0.9, 0.68, 0.32); // propellers
  return vec4(c, 1.0);
}

vec4 goesUnder(vec2 uv, vec3 hull, vec3 flank, float beat) {
  bool whole = flagged(FLAG_DIVES);
  bool great = flagged(FLAG_BREAKS);
  float g = vGone;
  // How far apart the halves are, how far they have tipped, how far the
  // water has come.
  float open = great ? 0.5 * smoothstep(0.15, 0.2, g) + 0.5 * smoothstep(0.2, 0.75, g)
                     : smoothstep(0.06, 0.8, g);
  float tip = great ? smoothstep(0.2, 0.78, g) : smoothstep(0.1, 0.85, g);
  float sea = great ? smoothstep(0.26, 0.97, g) : smoothstep(0.12, 0.96, g);
  float wide = great ? 0.38 : 0.3;
  float px = 1.0 / vSide;

  vec2 p = (floor(uv * vSide) + 0.5) * px - 0.5;
  float torn = fract(sin(dot(floor(p * vSide), vec2(12.9898, 78.233))) * 43758.5453);
  vec2 across = vec2(-vAxis.y, vAxis.x);
  vec2 q = vec2(dot(p, vAxis), dot(p, across));
  vec4 best = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    if (whole && i == 1) break;
    float s = i == 0 ? 1.0 : -1.0;
    vec2 h = q;
    float line;          // > 0: still above the water
    float shown = 0.0;   // width of keel in sight
    float deck = wide;   // width of deck in sight
    bool inside = false;
    if (whole) {
      line = 0.5 - h.x - mix(-0.05, 1.08, g);
    } else {
      h -= vec2(s * open * (great ? 0.17 : 0.13), s * open * (great ? 0.05 : 0.02));
      float turn = s * open * (great ? 0.55 : 0.5);
      h = vec2(h.x * cos(turn) + h.y * sin(turn), -h.x * sin(turn) + h.y * cos(turn));
      float pitch = tip * (i == 0 ? 1.12 : 0.5);
      float x = h.x * s / cos(pitch);
      // The bow stands up: the cut through its decks comes into view.
      float cut = i == 0 ? wide * 0.62 * sin(pitch) : 0.0;
      if (h.x * s < 0.0) {
        if (h.x * s < -cut || abs(h.y) > wide * 0.42) continue;
        inside = true;
        x = 0.0;
      } else if (open > 0.0 && x < 0.012 + torn * 0.04 && !inside && cut < px) {
        continue;        // jagged where it broke
      }
      line = x - mix(-0.04, 0.52, sea);
      h.x = s * x;
      if (i == 1) {
        float roll = tip * 2.5;
        shown = wide * (0.5 * sin(roll) + max(0.0, -cos(roll)));
        deck = wide * max(0.0, cos(roll));
      }
    }
    vec4 c;
    if (inside) {
      // Four decks, lit by the fire in them.
      float storey = floor((h.y / wide + 0.5) * 7.0);
      c = mod(storey, 2.0) < 0.5 ? vec4(flank * 0.25, 1.0)
                                 : vec4(burning(torn) * (1.0 - 0.6 * g), 1.0);
    } else {
      float u = h.y + (shown + deck) * 0.5;
      bool under = u < shown;
      float y = whole ? h.y
              : under ? (u / max(shown, 1e-4) - 0.5) * wide
                      : ((u - shown) / max(deck, 1e-4) - 0.5) * wide;
      if (!whole && (u < 0.0 || u > shown + deck)) y = 9.0;
      vec2 at = vAxis * h.x + across * y;
      vec2 texel = atlas(at + 0.5);
      if (texel.r > 0.0) {
        c = under ? keel(abs(h.x), u / shown, torn) : paint(texel, hull, flank, beat);
        if (!whole && !under) c.rgb *= 1.0 - 0.45 * smoothstep(0.0, 0.5, g) * step(0.35, torn);
        // The keel splits: light comes through before it breaks.
        if (great && open <= 0.0 && abs(h.x) < 0.02 + 0.05 * torn * smoothstep(0.02, 0.15, g)) {
          c = vec4(burning(torn), 1.0);
        }
      } else {
        // Foam all round what is still up.
        float side = h.y - sign(h.y) * 1.7 * px;
        float v = side + (shown + deck) * 0.5;
        float near = shown > v ? (v / max(shown, 1e-4) - 0.5) * wide
                               : ((v - shown) / max(deck, 1e-4) - 0.5) * wide;
        if (whole) near = side;
        if (line < -0.02 || torn < 0.45 + g * 0.4 ||
            atlas(vAxis * h.x * 0.97 + across * near + 0.5).r == 0.0) continue;
        c = vec4(0.88, 0.95, 1.0, 0.75);
      }
    }
    if (line < 0.0) {
      c.rgb = mix(c.rgb, vec3(0.12, 0.3, 0.46), 0.62);
      c.a *= max(0.0, 0.62 + line * 2.4) * (1.0 - smoothstep(0.8, 1.0, g));
    } else if (line < 1.5 * px && sea > 0.0) {
      c = vec4(0.94, 0.98, 1.0, 1.0);
    }
    if (c.a > best.a) best = c;
  }
  return best;
}

void main() {
  // Untargetable nukes render translucent so players know SAMs can't hit them
  float alphaMul = flagged(FLAG_FLICKER_UNTARGETABLE) ? uUntargetableAlpha : 1.0;

  // SovNation 3D: the shadow pass draws each unit's silhouette, offset by
  // its height (see the vertex shader), as a soft dark stain on the map.
  if (uShadow > 0.5) {
    if (atlas(vCellUV).r == 0.0) discard;
    if (flagged(FLAG_COMES)) alphaMul *= 1.0 - vGone;
    else if (vFlags > float(FLAG_SINKS) - 0.1) alphaMul *= 1.0 - smoothstep(0.8, 1.0, vGone);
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
  if (uAltView == 0 &&
      (flagged(FLAG_SINKS) || flagged(FLAG_DIVES) || flagged(FLAG_BREAKS))) {
    fragColor = goesUnder(vCellUV, hull, flank, beat);
    if (fragColor.a < 0.01) discard;
    return;
  }
  vec2 px = vec2(dFdx(vCellUV.x), dFdy(vCellUV.y)) * 0.25;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i & 1, i >> 1) * 2.0 - 1.0;
    vec4 p = paint(atlas(vCellUV + o * px), hull, flank, beat);
    if (vWear > 0.5) p.rgb = scarred(p.rgb, vCellUV + o * px);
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
#ifdef HEELS
  // The side that goes down is in the shade, the other one in the light.
  vec2 onHull = (floor(vCellUV * vSide) + 0.5) / vSide - 0.5;
  float right = dot(onHull, vec2(-vAxis.y, vAxis.x));
  color *= 1.0 - 0.08 * floor(vLean * clamp(right * 8.0, -1.0, 1.0) * 3.0 + 0.5);
#endif

  // Alt-view: solid affiliation color
  if (uAltView != 0) {
    // Trade ships: green if self is on either end, yellow if an ally is
    color = flagged(FLAG_TRADE_SELF) ? uSelfColor
      : flagged(FLAG_TRADE_FRIENDLY) ? uAllyColor
      : texelFetch(uAffiliation, ivec2(int(vOwnerID), 1), 0).rgb;
  } else if (flagged(FLAG_OUT_OF_SERVICE)) {
    // No planes, no landing: lights out.
    color = mix(color, vec3(dot(color, vec3(0.3, 0.5, 0.2))), 0.45) * 0.6;
  } else if (flagged(FLAG_LEAVES) || flagged(FLAG_STAYS) || flagged(FLAG_COMES)) {
    // Taken away pixel by pixel, or brought there.
    vec2 at = floor(vCellUV * vSide);
    float speck = fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
    if (speck < (flagged(FLAG_COMES) ? vGone : smoothstep(0.72, 1.0, vGone))) discard;
  } else if (flagged(FLAG_FALLS)) {
    // Charred, and lit by its own fire.
    float glow = step(0.5, fract(uTime * 11.0 + vCellUV.x * 3.0));
    color = mix(color * (1.0 - 0.6 * vGone), vec3(1.0, 0.5, 0.15), 0.22 * glow);
  } else if (flagged(FLAG_SUBMERGED)) {
    color = mix(color, vec3(0.16, 0.32, 0.46), 0.5);
    alphaMul = 0.6;
  }
  fragColor = vec4(color, alpha * alphaMul);
}
