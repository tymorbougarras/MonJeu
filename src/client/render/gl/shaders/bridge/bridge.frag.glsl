#version 300 es
precision highp float;

uniform sampler2D uPicture;   // material x 4, light (BridgeModel.ts)
uniform sampler2D uPaints;    // materials across, styles down
uniform sampler2D uPalette;   // countries: row 0 land, row 1 border
uniform float uOwner;
uniform int uStyle;
uniform float uNear;          // 1 the picture, 0 the bar
uniform vec4 uEnds;           // its two banks (tiles)
uniform float uPixel;         // side of a pixel of the bar (tiles)

in vec2 vAt;
in vec2 vTile;
flat in float vDay;
out vec4 fragColor;

vec3 byNight(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
  return mix(clamp(moon, 0.0, 1.0), c, vDay);
}

vec3 owned(float row) {
  return texture(uPalette, vec2((uOwner + 0.5) / float(PALETTE_SIZE), row)).rgb;
}

// As standing.frag.glsl: one light and one breath of the owner's colour over
// everything a country builds.
vec4 paint(vec2 at) {
  ivec2 size = textureSize(uPicture, 0);
  ivec2 p = ivec2(floor(at));
  if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, size))) return vec4(0.0);
  vec2 texel = texelFetch(uPicture, p, 0).rg * 255.0;
  int m = int(texel.r / 4.0 + 0.5);
  if (m == 0) return vec4(0.0);
  if (m == M_SHADOW) return vec4(0.05, 0.08, 0.2, 0.3);
  float k = texel.g / 255.0;
  vec3 land = owned(0.25);
  vec3 c = m == M_MAIN ? land
         : m == M_SIDE ? owned(0.75)
         : mix(texelFetch(uPaints, ivec2(m, uStyle), 0).rgb, land, 0.1);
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
  if (s < -0.6 || s > len + 0.6 || t > half_ + uPixel) return vec4(0.0);
  vec3 c = t > half_ ? vec3(0.2, 0.17, 0.25) : vec3(0.86, 0.8, 0.72);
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
  fragColor = vec4(sum.rgb / sum.a, min(sum.a, 1.0));
}
