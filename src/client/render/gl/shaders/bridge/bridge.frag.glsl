#version 300 es
precision highp float;

uniform sampler2D uPicture;   // material, light (BridgeLife.ts)
uniform sampler2D uPaints;    // materials across, styles down
uniform sampler2D uPalette;   // countries: row 0 land, row 1 border
uniform vec4 uWho;            // who holds its bank and the other, who comes from each
uniform int uStyle;
uniform float uNear;          // 1 the picture, 0 the bar
uniform vec4 uEnds;           // its two banks (tiles)
uniform float uPixel;         // side of a pixel of the bar (tiles)
uniform float uLaid;          // how much of it is there (tiles)
uniform float uGap;           // half the hole in its middle (tiles)
uniform float uShut;          // 1 nobody may cross
uniform float uLamps;         // 1 the lamps at its two ends are lit
uniform vec2 uOut;            // what of it those from its own bank fill: from, to
uniform vec2 uBack;           // and those from the other
uniform float uPlan;          // 0 it stands, 1 it is planned, 2 it may not stand there
uniform float uNow;
uniform float uShows;          // the share of its pixels still there

in vec2 vAt;
in vec2 vTile;
flat in float vDay;
out vec4 fragColor;

// A wreck goes pixel by pixel.
bool gone(vec2 p) {
  return uShows < 1.0 && fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) > uShows;
}

vec3 byNight(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
  return mix(clamp(moon, 0.0, 1.0), c, vDay);
}

// The colour of one of uWho's four; nobody's land is sand.
vec3 owned(int who) {
  float id = uWho[who];
  if (id < 0.5) return vec3(0.78, 0.7, 0.58);
  return texture(uPalette, vec2((id + 0.5) / float(PALETTE_SIZE), 0.25)).rgb;
}
// An army is the dark shade of its country, as on the land.
vec3 army(int who) {
  return owned(who) * 0.44;
}

// As standing.frag.glsl: the same light on everything a country builds.
vec4 paint(vec2 at) {
  ivec2 size = textureSize(uPicture, 0);
  ivec2 p = ivec2(floor(at));
  if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, size))) return vec4(0.0);
  vec2 texel = texelFetch(uPicture, p, 0).rg * 255.0;
  int m = int(texel.r + 0.5);
  if (m == 0 || gone(vec2(p))) return vec4(0.0);
  if (m == M_SHADOW) return vec4(0.04, 0.03, 0.07, 0.34);
  float k = texel.g / 255.0;
  vec3 c;
  if (m >= OWN) {
    int who = (m - OWN) >> 2;
    c = ((m - OWN) & 3) == 0 ? owned(who) : army(who);
  } else {
    c = texelFetch(uPaints, ivec2(m, uStyle), 0).rgb;
  }
  if (m == M_WINDOW && vDay < 0.55) return vec4(1.0, 0.88, 0.56, 1.0);
  c = k <= 0.5 ? c * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), k * 2.0)
               : mix(c, vec3(1.0), (k - 0.5) * 1.1);
  return vec4(vDay < 0.99 ? byNight(c) : c, 1.0);
}

// Light, edged dark, in whole pixels.
vec4 bar() {
  vec2 p = (floor(vTile / uPixel) + 0.5) * uPixel;
  vec2 ab = uEnds.zw - uEnds.xy;
  float len = max(length(ab), 0.01);
  vec2 u = ab / len;
  float s = dot(p - uEnds.xy, u);
  float t = abs(dot(p - uEnds.xy, vec2(-u.y, u.x)));
  float half_ = max(0.9, uPixel);
  if (s < -0.6 || s > min(uLaid, len) + 0.6 || t > half_ + uPixel) return vec4(0.0);
  if (abs(s - len * 0.5) < uGap || gone(p)) return vec4(0.0);
  vec3 c = t > half_ ? vec3(0.2, 0.17, 0.25)
         : s > uOut.x && s < uOut.y ? army(2) * 1.15
         : s > uBack.x && s < uBack.y ? army(3) * 1.15
         : vec3(0.86, 0.8, 0.72) * (1.0 - 0.45 * uShut);
  return vec4(byNight(c), 1.0);
}

void main() {
  vec4 sum = vec4(0.0);
  if (uNear < 1.0) {
    vec4 b = bar() * (1.0 - uNear);
    sum += vec4(b.rgb, 1.0) * b.a;
  }
  if (uNear > 0.0) {
    vec2 px = fwidth(vAt);
    vec4 near = vec4(0.0);
    // Four looks a screen pixel; one is enough up close.
    if (px.x < 0.24) {
      near = paint(vAt);
      near.rgb *= near.a;
    } else {
      for (int i = 0; i < 4; i++) {
        vec4 p = paint(vAt + (vec2(i & 1, i >> 1) - 0.5) * 0.5 * px);
        near += vec4(p.rgb * p.a, p.a) * 0.25;
      }
    }
    sum += near * uNear;
  }
  if (sum.a < 0.01) discard;
  vec3 c = sum.rgb / sum.a;
  float a = min(sum.a, 1.0);
  // By night its lamps light each end of it, by steps.
  if (uLamps * uNear > 0.0 && vDay < 0.55) {
    vec2 spot = vTile - fract(vAt) / float(ATLAS_PX);
    float near = min(distance(spot, uEnds.xy), distance(spot, uEnds.zw));
    float lit = floor(max(0.0, 1.0 - near / 3.6) * 4.0 + 0.5) / 4.0;
    c = min(c * (1.0 + lit * vec3(1.5, 1.05, 0.45)), vec3(1.0));
  }
  // As standing.frag.glsl: a blueprint, breathing.
  if (uPlan > 1.5) c = mix(c, vec3(0.95, 0.28, 0.24), 0.55);
  else if (uPlan > 0.5) c = mix(c, vec3(0.8, 0.95, 1.0), 0.22);
  if (uPlan > 0.5) a *= 0.72 + 0.1 * sin(uNow * 4.0);
  fragColor = vec4(c, a);
}
