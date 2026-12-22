#version 300 es
precision highp float;

uniform sampler2D uAtlas;     // material x 4, light
uniform sampler2D uPalette;   // countries: row 0 land, row 1 border
uniform sampler2D uPaints;    // materials across, styles down
uniform float uNow;

in vec2 vAt;
in float vRow;
flat in vec4 vCell;
flat in float vOwner;
flat in float vSeed;
flat in float vStyle;
flat in float vState;         // Plan.ts: State
flat in float vShow;
flat in float vDay;
flat in float vRaise;
flat in float vSnow;
flat in float vTurned;
flat in float vLit;           // 1: as many windows lit as usual
out vec4 fragColor;

vec3 owned(float row) {
  if (vOwner < 0.5) return vec3(0.78, 0.7, 0.58);
  return texture(uPalette, vec2((vOwner + 0.5) / float(PALETTE_SIZE), row)).rgb;
}

vec4 paint(vec2 at, vec3 land, vec3 edge) {
  if (at.x < vCell.x || at.y < vCell.y || at.x >= vCell.z || at.y >= vCell.w) return vec4(0.0);
  vec2 texel = texelFetch(uAtlas, ivec2(at), 0).rg * 255.0;
  int m = int(texel.r / 4.0 + 0.5);
  if (m == 0) return vec4(0.0);
  bool off = int(vState + 0.5) == 1;
  if (m == M_SHADOW) return vec4(0.14, 0.08, 0.2, 0.24);
  float k = texel.g / 255.0;
  vec4 stuff = texelFetch(uPaints, ivec2(m, int(vStyle + 0.5)), 0);
  // A breath of the country's own colour over everything it builds.
  vec3 c = m == M_MAIN ? land : m == M_SIDE ? edge : mix(stuff.rgb, land, 0.1);
  float glow = 0.0;
  bool leaves = m == M_LEAF || m == M_LEAF2;
  if (leaves && vTurned > 0.5) {
    float l = dot(c, vec3(0.3, 0.55, 0.15)) * 1.7;
    c = l * mix(vec3(1.3, 0.62, 0.26), vec3(1.3, 0.98, 0.36), fract(vSeed * 0.27));
  }
  // Snow on what looks up: roofs and crowns, lit or not.
  if (vSnow > 0.0 && (leaves || m == M_ROOF || m == M_ROOF2 || m == M_FLAT || m == M_BARN || m == M_GRASS)) {
    c = mix(c, vec3(0.92, 0.96, 1.0), vSnow * (leaves ? 0.55 : 0.78));
  }
  if (m == M_WINDOW) {
    // Lights come on one by one as it gets dark.
    float h = fract(sin(dot(floor(at), vec2(12.9898, 78.233)) + vSeed) * 43758.5453);
    if (!off && vDay < 0.55 && h > 1.0 - (0.78 - 0.3 * vDay) * vLit) {
      c = h > 0.8 ? vec3(1.0, 0.95, 0.78) : vec3(1.0, 0.8, 0.42);
      k = 0.5;
      glow = 1.0;
    }
  } else if (m == M_LAMP && !off) {
    glow = step(0.5, fract(uNow * 0.7 + vSeed * 0.13));
    k = 0.5;
    c *= 0.45 + 0.55 * glow;
  } else if (m == M_FIRE && !off) {
    float f = fract(uNow * 7.0 + at.x * 0.37 + at.y * 0.21 + vSeed);
    c = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.9, 0.5), step(0.5, f));
    k = 0.5;
    glow = 1.0;
  }
  // Violet shade, white sun: the same light as on the ships.
  c = k <= 0.5 ? c * mix(vec3(0.42, 0.38, 0.55), vec3(1.0), k * 2.0)
               : mix(c, vec3(1.0), (k - 0.5) * 1.1);
  if (glow < 0.5 && vDay < 0.99) {
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
    c = mix(clamp(moon, 0.0, 1.0), c, vDay);
  }
  if (off) c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 0.25) * vec3(0.6, 0.6, 0.68);
  return vec4(c, stuff.a);
}

void main() {
  // What hasn't come out of the ground yet.
  if (vRow > vCell.w - vCell.y - vRaise) discard;
  vec3 land = owned(0.25);
  vec3 edge = owned(0.75);
  vec2 px = fwidth(vAt);
  vec4 sum = vec4(0.0);
  // Four looks a screen pixel; one is enough up close.
  if (px.x < 0.24) {
    sum = paint(vAt, land, edge);
    sum.rgb *= sum.a;
  } else {
    for (int i = 0; i < 4; i++) {
      vec2 o = (vec2(i & 1, i >> 1) - 0.5) * 0.5 * px;
      vec4 p = paint(vAt + o, land, edge);
      sum += vec4(p.rgb * p.a, p.a) * 0.25;
    }
  }
  if (sum.a < 0.01) discard;
  vec3 c = sum.rgb / sum.a;
  float a = sum.a * vShow;
  if (vState > 1.5) {
    // Only planned: like a blueprint, breathing; red where it may not stand.
    bool refused = vState > 2.5;
    c = mix(c, refused ? vec3(0.95, 0.28, 0.24) : vec3(0.8, 0.95, 1.0), refused ? 0.55 : 0.22);
    a *= 0.72 + 0.1 * sin(uNow * 4.0);
  }
  fragColor = vec4(c, a);
}
