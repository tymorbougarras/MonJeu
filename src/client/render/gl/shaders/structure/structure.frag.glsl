#version 300 es
precision highp float;

uniform sampler2D uPalette;
uniform sampler2D uAtlas;
uniform sampler2D uAffiliation;   // 256×2 RGBA8 — row 1 = unit affiliation
uniform sampler2D uEffect;        // RGBA32F — shared effect palette, keyed by
                                  //   ownerID. The structures block starts at row
                                  //   STRUCT_EFFECT_ROW_BASE; same layout as
                                  //   trail.frag.glsl (row r = color r's rgb;
                                  //   row 0.a = count, 1.a = styleId,
                                  //   2.a = scalar0, 3.a = scalar1)
uniform float uTime;              // seconds, for animated effect styles
uniform float uHoverOwner;        // smallID of the hovered territory's owner
                                  //   (0 = none) — gates the structures effect
uniform float uDpr;
uniform float uGhostAlpha;       // 1.0 = normal, <1.0 = ghost transparency
uniform vec3  uOutlineColor;     // ghost outline color (vec3(0) = no outline)
uniform int   uAltView;
uniform int   uHighlightMask;   // bitmask of atlas columns to highlight (0 = off)
uniform float uHighlightOutlineW; // outline width for highlighted structures
uniform float uHighlightDimAlpha; // alpha multiplier for non-highlighted structures
uniform float uFillDarken;      // HSV value multiplier on icon fill
uniform float uBorderDarken;    // HSV value multiplier on icon border
uniform float uIconAlpha;       // global multiplier on final icon alpha
uniform vec3  uIconColor;       // color of the inner icon glyph (was white)
uniform float uIconDarken;      // >0: glyph = darkened player color instead of uIconColor
uniform float uLocalPlayerID;

in vec2  vLocalPos;
in vec2  vAtlasUV;
flat in float vOwnerID;
flat in float vState;             // a kind of ring + how much of it is lit
                                  //   (StructureRings.ts)
flat in float vMarkedForDeletion;
flat in float vAtlasIdx;
flat in float vSize;
flat in float vPinned;
flat in float vPresence;         // its opacity, less for another country's
flat in float vBare;             // 1: its icon alone, without the piece
flat in float vStage;            // 1, 2 or 3: how much it has grown

out vec4 fragColor;

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(1.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}

vec3 darken(vec3 rgb, float vScale) {
  vec3 hsv = rgb2hsv(rgb);
  hsv.z *= vScale;
  return hsv2rgb(hsv);
}

// The owner's structures cosmetic color, if equipped. Reads the structures
// block of the shared effect palette; the gradient/transition math mirrors
// trail.frag.glsl so the same catalog attributes look identical on both.
// Returns false when the owner has no structures effect (count 0).
bool structuresEffectColor(int owner, out vec3 color) {
  const int rowBase = STRUCT_EFFECT_ROW_BASE;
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
    // gradient — the palette spans the icon's diagonal once, so the whole
    // gradient is visible across the shape (world-space banding like the
    // trail's would put the entire icon inside one band and read as a flat
    // color). It scrolls along the diagonal at the trail-equivalent pace:
    // one full slide every colorSize · count / movementSpeed seconds,
    // so both knobs keep their trail timing semantics.
    float colorSize = max(texelFetch(uEffect, ivec2(owner, rowBase + 2), 0).a, 0.001);
    float movementSpeed = texelFetch(uEffect, ivec2(owner, rowBase + 3), 0).a;
    float dn = (vLocalPos.x + vLocalPos.y) * 0.5; // icon diagonal, -0.5..0.5
    float phase =
      fract(dn - uTime * movementSpeed / (colorSize * float(count)));
    float f = phase * float(count);
    int i = int(f) % count;
    int j = (i + 1) % count;
    vec3 a = texelFetch(uEffect, ivec2(owner, rowBase + i), 0).rgb;
    vec3 b = texelFetch(uEffect, ivec2(owner, rowBase + j), 0).rgb;
    color = mix(a, b, fract(f));
  }
  return true;
}

#define PI 3.14159265

const int BUILDING = 1;
const int OUTAGE = 2;
const int RELOADING = 3;
const int DEMOLITION = 4;
const int POWER_CUT = 5;
const int CLOSED = 6;

// Signed distance to regular polygon edge.
// R = circumradius (center-to-vertex), n = sides, rot = rotation in radians.
// Returns negative inside, positive outside.
float sdPolygon(vec2 p, float R, float n, float rot) {
  float an = PI / n;
  float a = atan(p.y, p.x) - rot;
  a = mod(a + an, 2.0 * an) - an;
  return length(p) * cos(a) - R * cos(an);
}

float sdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

// A silhouette of its own for each kind of building, told apart when it is
// ten pixels wide and no icon shows. y grows downward.
// Atlas indices: 0=City, 1=Port, 2=Factory, 3=DefensePost, 4=SAM, 5=Silo,
// 6=Airport, 7=Farm, 8=Coastal battery, 9..17=resource sites.
float shapeSDF(vec2 p, float R) {
  int kind = int(vAtlasIdx + 0.5);
  if (kind == 0) return length(p) - R;                 // City: a full disc
  if (kind == 1) {                                     // Port: a hull
    vec2 q = vec2(p.x, p.y + R * 0.12);
    float hull = q.y < 0.0 ? sdBox(q + vec2(0.0, R * 0.32), vec2(R * 0.98, R * 0.32))
                           : length(q) - R * 0.98;
    return hull;
  }
  if (kind == 2) {                                     // Factory: a cog
    float teeth = smoothstep(-0.35, 0.35, cos(atan(p.y, p.x) * 8.0));
    return length(p) - R * mix(0.82, 1.02, teeth);
  }
  if (kind == 3) {                                     // Defense post: a shield
    vec2 q = vec2(abs(p.x), p.y + R * 0.1);
    return q.y < 0.0 ? sdBox(q + vec2(0.0, R * 0.38), vec2(R * 0.84, R * 0.4))
                     : length(q + vec2(R * 0.3, 0.0)) - R * 1.14;
  }
  if (kind == 4)                                       // SAM: a square, corners cut
    return max(sdBox(p, vec2(R * 0.88)), (abs(p.x) + abs(p.y)) * 0.7071 - R * 1.02);
  if (kind == 5)                                       // Silo: a warning triangle
    return max(sdPolygon(p - vec2(0.0, R * 0.2), R * 1.3, 3.0, -PI * 0.5), length(p) - R * 1.03);
  if (kind == 6)                                       // Airport: a wide pill
    return sdBox(p, vec2(R * 0.5, 0.0)) - R * 0.68;
  if (kind == 7) {                                     // Farm: a barn
    float walls = sdBox(p - vec2(0.0, R * 0.3), vec2(R * 0.82, R * 0.56));
    float roof = max(dot(vec2(abs(p.x), -p.y), vec2(0.5736, 0.8192)) - R * 0.78, p.y);
    return min(walls, roof);
  }
  if (kind == 8)                                       // Coastal battery: a dome
    return max(length(p - vec2(0.0, R * 0.36)) - R * 1.0, p.y - R * 0.6);
  return sdPolygon(p, R, 4.0, 0.0);                    // Resource site: a diamond
}

// The icon of each trade has its own light: the colour of what it makes.
vec3 tradeTint() {
  int kind = int(vAtlasIdx + 0.5);
  if (kind == 0) return vec3(1.0, 0.97, 0.88);
  if (kind == 1) return vec3(0.72, 0.87, 1.0);
  if (kind == 2) return vec3(1.0, 0.79, 0.6);
  if (kind == 3) return vec3(0.9, 0.93, 0.72);
  if (kind == 4) return vec3(0.8, 0.93, 0.62);
  if (kind == 5) return vec3(1.0, 0.68, 0.62);
  if (kind == 6) return vec3(0.8, 0.95, 1.0);
  if (kind == 7) return vec3(1.0, 0.88, 0.5);
  if (kind == 8) return vec3(0.9, 0.93, 0.72);
  return vec3(1.0, 0.92, 0.72);
}

void main() {
  int ring = int(vState);
  float dist = length(vLocalPos);
  float radius = 0.45;
  // Never less than a pixel and a half, never thicker than on a full token.
  float borderWidth = clamp(1.5 / vSize, 0.05, 0.12);

  float sdf = shapeSDF(vLocalPos, radius);
  float fw = fwidth(dist);

  // When highlight is active, expand the region to include the outer outline band.
  float highlightOutlineW = uHighlightMask != 0 ? max(uHighlightOutlineW, 2.5 / vSize) : 0.0;
  float outerAlpha = 1.0 - smoothstep(-fw, fw, sdf - highlightOutlineW);

  // SovNation 3D: each structure is a thick token standing on the map. Its
  // side shows below the face (y grows downward on screen) and it casts a
  // soft shadow to the lower right, away from the light.
  float th = 0.075;
  float sdfSide = min(shapeSDF(vLocalPos - vec2(0.0, th * 0.5), radius),
                      shapeSDF(vLocalPos - vec2(0.0, th), radius));
  float sideAlpha = 1.0 - smoothstep(-fw, fw, sdfSide);
  float sdfShadow = shapeSDF(vLocalPos - vec2(0.06, th + 0.05), radius);
  float shadowAlpha = 0.34 * (1.0 - smoothstep(-0.03, 0.09, sdfShadow));

  if (vPinned <= 0.0 && outerAlpha <= 0.0 && sideAlpha <= 0.0 && shadowAlpha <= 0.004) discard;

  float borderMask = 1.0 - smoothstep(-fw, fw, sdf + borderWidth);

  // Player color
  vec4 fillColor;
  vec4 borderColor;

  if (uAltView != 0 && ring != BUILDING) {
    vec3 ac = texelFetch(uAffiliation, ivec2(int(vOwnerID), 1), 0).rgb;
    fillColor = vec4(darken(ac, uFillDarken), 1.0);
    borderColor = vec4(darken(ac, uBorderDarken), 1.0);
  } else if (ring == BUILDING) {
    fillColor = vec4(198.0/255.0, 198.0/255.0, 198.0/255.0, 1.0);
    borderColor = vec4(127.0/255.0, 127.0/255.0, 127.0/255.0, 1.0);
  } else {
    int owner = int(vOwnerID + 0.5);
    int local = int(uLocalPlayerID);
    float u = (vOwnerID + 0.5) / float(PALETTE_SIZE);
    fillColor = texture(uPalette, vec2(u, 0.25));
    // if local player, use territory color because the border color is grey
    borderColor = texture(uPalette, vec2(u, owner == local ? 0.25 : 0.75));
    // Darken via HSV value so hue/saturation stay intact
    // vScale < 1.0 = darker, > 1.0 = brighter
    fillColor.rgb = darken(fillColor.rgb, uFillDarken);
    borderColor.rgb = darken(borderColor.rgb, uBorderDarken);
    fillColor.a = 1.0;
    borderColor.a = 1.0;
  }

  // structures cosmetic: recolor the fill with the owner's effect (raw catalog
  // colors, like trails — no darken) while their territory is hovered. The
  // local player's own effect always shows — touch devices never hover, and
  // buyers should see what they paid for. The border keeps the player color
  // so ownership stays readable. Skipped for alt view and construction gray.
  bool effectActive = false;
  if (uAltView == 0 && ring != BUILDING && ring != OUTAGE && ring < POWER_CUT) {
    int effOwner = int(vOwnerID + 0.5);
    if ((effOwner == int(uHoverOwner + 0.5) ||
         effOwner == int(uLocalPlayerID)) && effOwner > 0) {
      vec3 effectRGB;
      if (structuresEffectColor(effOwner, effectRGB)) {
        fillColor.rgb = effectRGB;
        effectActive = true;
      }
    }
  }

  bool off = ring == OUTAGE || ring == POWER_CUT;
  if (ring != BUILDING) fillColor.rgb *= 1.0 - 0.42 * vPinned;
  if (off) {
    // Switched off: no colour left but a trace of its owner's.
    fillColor.rgb = mix(vec3(dot(fillColor.rgb, vec3(0.299, 0.587, 0.114))), fillColor.rgb, 0.25) * 0.55;
  }

  if (ring == CLOSED) {
    // Nothing comes or goes: half its colour left.
    fillColor.rgb = mix(vec3(dot(fillColor.rgb, vec3(0.299, 0.587, 0.114))), fillColor.rgb, 0.5) * 0.8;
  }

  // The greatest there are: a light rim, seen from afar.
  float greatest = step(2.5, vStage) * (1.0 - vPinned);
  borderColor.rgb = mix(borderColor.rgb, vec3(0.93, 0.88, 0.8), 0.85 * greatest);
  vec4 bgColor = mix(borderColor, fillColor, borderMask);
  // Lit from the upper left: the face brightens toward the top, the rim
  // catches light on its upper-left edge and falls dark on the lower right.
  vec2 nrm = dist > 1e-4 ? vLocalPos / dist : vec2(0.0);
  float rimLight = dot(nrm, normalize(vec2(-0.6, -0.8)));
  float onRim = 1.0 - borderMask;
  bgColor.rgb *= 1.0 + onRim * 0.28 * rimLight;
  bgColor.rgb *= 1.0 + (1.0 - onRim) * (-vLocalPos.y) * 0.32;

  // Sample icon from atlas (white on transparent)
  // Only on a token large enough for it to be read
  float iconAlpha = 0.0;
  float edgeAlpha = 0.0; // the dark edge of an icon alone
  float legible = smoothstep(9.0, 12.5, vSize / uDpr);
  if (legible > 0.0) {
    // Clamp UV to this atlas column to prevent bleeding into neighbours
    // when uIconFill shrinks the icon (expanding UV range beyond column).
    float colStart = vAtlasIdx / float(ATLAS_COLS);
    float colEnd = (vAtlasIdx + 1.0) / float(ATLAS_COLS);
    vec2 safeUV = vec2(clamp(vAtlasUV.x, colStart, colEnd), clamp(vAtlasUV.y, 0.0, 1.0));
    vec4 iconSample = texture(uAtlas, safeUV);
    // Zero out icon outside the valid UV region (clamped pixels would repeat the edge)
    float inBounds = step(colStart, vAtlasUV.x) * step(vAtlasUV.x, colEnd)
                   * step(0.0, vAtlasUV.y) * step(vAtlasUV.y, 1.0);
    // Clip to fill area so icon doesn't bleed into the border ring.
    iconAlpha = iconSample.a * mix(borderMask, 1.0, vBare) * inBounds * legible;
    if (vBare > 0.0) {
      // Crisp, on the blur of itself that a smaller copy of the atlas gives.
      iconAlpha = mix(iconAlpha, smoothstep(0.2, 0.75, iconAlpha), vBare);
      edgeAlpha = smoothstep(0.04, 0.34, texture(uAtlas, safeUV, 1.9).a) * 0.9 * inBounds * legible;
    }
  }

  // Composite: tinted icon over player-colored shape.
  // Classic icons (uIconDarken > 0) tint the glyph with a darkened player
  // color. When the shape itself is already dark, that darkened glyph blends
  // into the shape (and the dark territory behind it) and becomes unreadable —
  // so flip the glyph to the light icon color when the fill is too dark.
  // While the structures effect is animating the fill, the flip becomes a
  // smooth luminance fade so the glyph cross-fades instead of snapping;
  // without the effect this is the classic hard threshold, pixel-identical
  // to having no cosmetic equipped.
  vec3 glyphColor = uIconColor * tradeTint();
  if (off) glyphColor = vec3(0.62, 0.62, 0.7);
  else if (uIconDarken > 0.0) {
    float fillLum = dot(fillColor.rgb, vec3(0.299, 0.587, 0.114));
    if (effectActive) {
      float t = smoothstep(0.25, 0.45, fillLum); // 0 = dark fill → light glyph
      glyphColor = mix(uIconColor, darken(fillColor.rgb, uIconDarken), t);
    } else {
      glyphColor =
        fillLum < 0.25 ? uIconColor : darken(fillColor.rgb, uIconDarken);
    }
  }
  // On something as small as a pin, only light on dark can be read.
  if (!off) glyphColor = mix(glyphColor, tradeTint(), vPinned);
  vec3 finalRGB = mix(bgColor.rgb, glyphColor, iconAlpha);

  // SovNation: a captured structure converting: a gold ring sweeps round
  // it as it comes over, over a darker track.
  if (vMarkedForDeletion >= 2.0) {
    float p = vMarkedForDeletion - 2.0;
    float ringR = radius * 0.82;
    float ringW = max(radius * 0.11, fw * 1.5);
    float onRing = 1.0 - smoothstep(ringW - fw, ringW + fw, abs(dist - ringR));
    // Clockwise from the top.
    float a = atan(vLocalPos.x, -vLocalPos.y) / 6.2831853 + 0.5;
    float filled = step(a, p);
    vec3 ringColor = mix(vec3(0.18, 0.12, 0.22), vec3(0.95, 0.78, 0.38), filled);
    finalRGB = mix(finalRGB, ringColor, onRing * 0.95);
    // Shape dimmed a little: not yours to use yet.
    finalRGB *= 1.0 - 0.18 * (1.0 - onRing);
  }

  // What it counts: a ring along its edge that fills or runs out, clockwise
  // from the top.
  if (ring != 0 && ring < POWER_CUT) {
    vec3 color = ring == BUILDING ? vec3(1.0, 0.8, 0.26)
               : ring == OUTAGE ? vec3(0.62, 0.9, 1.0)
               : ring == RELOADING ? vec3(1.0, 0.56, 0.32) : vec3(1.0, 0.3, 0.28);
    float ringW = max(radius * 0.1, fw * 1.4);
    float onRing = 1.0 - smoothstep(ringW - fw, ringW + fw, abs(sdf + ringW * 1.3));
    float a = atan(vLocalPos.x, -vLocalPos.y) / 6.2831853;
    float lit = step(a < 0.0 ? a + 1.0 : a, fract(vState));
    finalRGB = mix(finalRGB, mix(vec3(0.16, 0.13, 0.22), color, lit), onRing * 0.95);
  }

  // Closed: a bordeaux bar right across it, cream at its edges.
  if (ring == CLOSED) {
    float across = abs(vLocalPos.x + vLocalPos.y) * 0.7071;
    float barW = max(radius * 0.17, fw * 1.1);
    float rimW = barW + max(radius * 0.1, fw * 0.9);
    finalRGB = mix(finalRGB, vec3(0.93, 0.88, 0.8), 1.0 - smoothstep(rimW - fw, rimW + fw, across));
    finalRGB = mix(finalRGB, vec3(0.5, 0.13, 0.22), 1.0 - smoothstep(barW - fw, barW + fw, across));
  }

  // Red X overlay for units marked for deletion
  if (vMarkedForDeletion > 0.5 && vMarkedForDeletion < 1.5) {
    float lineW = max(0.025, fw * 1.5);
    float d1 = abs(vLocalPos.x - vLocalPos.y) * 0.7071; // dist to y=x diagonal
    float d2 = abs(vLocalPos.x + vLocalPos.y) * 0.7071; // dist to y=-x diagonal
    float dMin = min(d1, d2);
    // Extend arms close to the circle edge
    float maskR = max(radius * 1.55, fw * 6.0);
    float mask = 1.0 - smoothstep(maskR - fw, maskR, dist);
    float xLine = (1.0 - smoothstep(lineW - fw, lineW + fw, dMin)) * mask;
    finalRGB = mix(finalRGB, vec3(1.0, 0.25, 0.25), xLine * 0.95);
  }

  // Ghost tint — blend entire surface toward uOutlineColor when non-zero
  float tintActive = step(0.01, dot(uOutlineColor, uOutlineColor));
  finalRGB = mix(finalRGB, uOutlineColor, tintActive * 0.5);

  float finalAlpha = bgColor.a * outerAlpha * uGhostAlpha * uIconAlpha;

  // Build-button hover highlight: white outline on matching types, dim the rest
  if (uHighlightMask != 0) {
    int bit = 1 << int(vAtlasIdx + 0.5);
    if ((uHighlightMask & bit) != 0) {
      // White outline band outside the shape edge (matches game's OutlineFilter)
      float shapeEdge = 1.0 - smoothstep(-fw, fw, sdf);           // 1 inside shape, 0 outside
      float expandedEdge = 1.0 - smoothstep(-fw, fw, sdf - highlightOutlineW); // includes outline band
      float outlineBand = expandedEdge - shapeEdge;                // 1 in outline region only
      finalRGB = mix(finalRGB, vec3(1.0), outlineBand);
      finalAlpha = max(finalAlpha, outlineBand);
    } else {
      finalAlpha *= uHighlightDimAlpha;
    }
  }

  // Under the face: the token's side (the rim colour in shade, a little
  // lighter toward its middle) over its cast shadow.
  float faceA = outerAlpha <= 0.0 ? 0.0 : finalAlpha;
  float underScale = uGhostAlpha * uIconAlpha *
      (uHighlightMask != 0 && (uHighlightMask & (1 << int(vAtlasIdx + 0.5))) == 0
           ? uHighlightDimAlpha : 1.0);
  vec3 sideRGB = borderColor.rgb * (0.5 + 0.18 * (1.0 - abs(vLocalPos.x) / radius));
  float sideA = sideAlpha * underScale;
  float shA = shadowAlpha * underScale * (1.0 - sideAlpha);
  vec3 underRGB = sideA > 0.0 ? sideRGB : vec3(0.05, 0.03, 0.08);
  float underA = max(sideA, shA);
  float outA = faceA + underA * (1.0 - faceA);
  vec3 outRGB = finalRGB * faceA + underRGB * underA * (1.0 - faceA);
  if (vBare > 0.0) {
    // The icon alone, edged with its country's darkest shade.
    float bareA = max(iconAlpha, edgeAlpha) * underScale;
    vec3 edge = borderColor.rgb;
    if (ring == BUILDING) {
      // It fills from the ground up as its building does.
      edge = vec3(0.13, 0.11, 0.18);
      if (0.5 - vLocalPos.y > fract(vState)) glyphColor = vec3(0.5, 0.49, 0.56);
    }
    vec3 bareRGB = mix(edge, glyphColor, iconAlpha);
    outRGB = mix(outRGB, bareRGB * bareA, vBare);
    outA = mix(outA, bareA, vBare);
  }
  // Its stage, on a pin: nothing, then two small squares below, then three.
  if (vStage > 1.5 && vPinned > 0.5) {
    float half_ = max(0.075, 1.25 * uDpr / vSize);
    float apart = half_ * 3.4;
    float x = vLocalPos.x / apart + (vStage - 1.0) * 0.5;
    x = (x - clamp(floor(x + 0.5), 0.0, vStage - 1.0)) * apart;
    float box = max(abs(x), abs(vLocalPos.y - 0.55)) - half_;
    float mark = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, box);
    float around = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, box - 1.2 * uDpr / vSize);
    float a = max(mark, around * 0.85) * underScale;
    outRGB = mix(outRGB, mix(borderColor.rgb, glyphColor, mark), a);
    outA = max(outA, a);
  }
  if (outA <= 0.002) discard;
  outRGB /= outA;
  fragColor = vec4(outRGB, outA * vPresence);
}
