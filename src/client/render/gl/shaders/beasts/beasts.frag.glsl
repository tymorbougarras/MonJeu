#version 300 es
precision highp float;

uniform sampler2D uAtlas;  // what it is x 16, light
uniform sampler2D uCoats;  // what it is across, coats down

in vec2 vAt;
flat in vec4 vCell;
flat in int vCoat;
flat in float vShow;
flat in float vDay;
out vec4 fragColor;

// Ordered dots: an animal comes and goes pixel by pixel.
float dots(ivec2 p) {
  int x = p.x & 3, y = p.y & 3;
  int m = x ^ y;
  int v = ((y & 1) << 0) | ((m & 1) << 1) | (((y >> 1) & 1) << 2) | (((m >> 1) & 1) << 3);
  // Bits the other way round: the first dots lie far apart.
  v = ((v & 1) << 3) | ((v & 2) << 1) | ((v & 4) >> 1) | ((v & 8) >> 3);
  return (float(v) + 0.5) / 16.0;
}

vec4 paint(vec2 at) {
  if (at.x < vCell.x || at.y < vCell.y || at.x >= vCell.z || at.y >= vCell.w) return vec4(0.0);
  ivec2 p = ivec2(at);
  vec2 texel = texelFetch(uAtlas, p, 0).rg * 255.0;
  int m = int(texel.r / 16.0 + 0.5);
  if (m == 0 || dots(p) > vShow) return vec4(0.0);
  if (m == M_SHADOW) return vec4(0.14, 0.08, 0.2, 0.24);
  vec4 stuff = texelFetch(uCoats, ivec2(m, vCoat), 0);
  if (stuff.a < 0.5) return vec4(0.0);
  float k = texel.g / 255.0;
  // The same light as on the houses: standing.frag.glsl.
  vec3 c = k <= 0.5 ? stuff.rgb * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), k * 2.0)
                    : mix(stuff.rgb, vec3(1.0), (k - 0.5) * 1.1);
  if (vDay < 0.99) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
    c = mix(clamp(moon, 0.0, 1.0), c, vDay);
  }
  return vec4(c, 1.0);
}

void main() {
  vec2 px = fwidth(vAt);
  // Four looks a screen pixel; one is enough up close.
  if (px.x < 0.24) {
    vec4 one = paint(vAt);
    if (one.a < 0.01) discard;
    fragColor = one;
    return;
  }
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    vec4 p = paint(vAt + (vec2(i & 1, i >> 1) - 0.5) * 0.5 * px);
    sum += vec4(p.rgb * p.a, p.a) * 0.25;
  }
  if (sum.a < 0.01) discard;
  fragColor = vec4(sum.rgb / sum.a, sum.a);
}
