#version 300 es
precision highp float;

uniform sampler2D uMedals;  // 13 across; gold, then silver
uniform sampler2D uPalette;
uniform float uNow;
uniform bool uShine;

in vec2 vAt;
flat in float vWonder;
flat in float vOwner;
flat in float vGot;
flat in float vPays;
flat in float vTaken;
flat in float vShow;
out vec4 fragColor;

const float TAU = 6.2831853;
const vec3 INK = vec3(0.17, 0.12, 0.2);
const vec3 GOLD = vec3(1.0, 0.86, 0.46);

float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }

vec3 owned(float row) {
  return texture(uPalette, vec2((vOwner + 0.5) / float(PALETTE_SIZE), row)).rgb;
}

// The coin itself, one look.
vec4 coin(vec2 p) {
  float r = length(p);
  vec2 cell = floor(p) + 13.0;
  if (cell.x >= 0.0 && cell.y >= 0.0 && cell.x < 26.0 && cell.y < 26.0) {
    float row = vPays >= 0.0 ? 0.0 : 26.0;
    vec4 c = texelFetch(uMedals, ivec2(cell.x + 26.0 * vWonder, cell.y + row), 0);
    if (c.a > 0.5) return vec4(c.rgb, 1.0);
  }
  if (vOwner < 0.5) return vec4(INK, r < 14.6 ? 0.55 : 0.0);
  // Round it, the colours of who has it: a clock that fills while they earn it.
  if (r < 15.4) {
    float turn = fract(atan(p.x, -p.y) / TAU + 1.0);
    vec3 c = owned(0.25);
    float light = p.y < 0.0 ? 1.12 : 0.88;
    if (turn > vGot) c = vec3(0.36, 0.31, 0.38);
    return vec4(clamp(c * light, 0.0, 1.0), 1.0);
  }
  return vec4(INK, r < 16.6 ? 0.9 : 0.0);
}

void main() {
  vec2 px = fwidth(vAt);
  vec4 sum = vec4(0.0);
  if (px.x < 0.7) {
    sum = coin(vAt);
    sum.rgb *= sum.a;
  } else {
    for (int i = 0; i < 4; i++) {
      vec4 c = coin(vAt + (vec2(i & 1, i >> 1) - 0.5) * 0.5 * px);
      sum += vec4(c.rgb * c.a, c.a) * 0.25;
    }
  }
  vec3 c = sum.a > 0.0 ? sum.rgb / sum.a : vec3(0.0);
  float a = sum.a;

  vec2 cell = floor(vAt) + 0.5;
  float r = length(cell);
  if (vPays >= 0.0) {
    // A gleam runs over the gold now and then.
    float sweep = mod(uNow + vWonder * 1.7, 6.5) * 60.0 - 24.0;
    if (vPays < 0.8) sweep = vPays * 70.0 - 24.0;
    float d = abs(cell.x + cell.y * 0.6 - sweep);
    if (r < 12.6 && (uShine || vPays < 0.8)) c = mix(c, vec3(1.0), d < 2.0 ? 0.6 : d < 4.0 ? 0.25 : 0.0);
    // The moment it is won: rays, then sparks that fall.
    if (vPays < 1.6) {
      float t = vPays;
      float turn = atan(cell.y, cell.x) / TAU * 12.0 + 0.5;
      float ray = abs(fract(turn) - 0.5) * r * TAU / 12.0;
      float from = 16.0 + t * 16.0;
      float to = 18.0 + sqrt(min(1.0, t / 0.5)) * (mod(floor(turn), 2.0) < 0.5 ? 13.0 : 9.0);
      if (r > from && r < to && ray < 1.1) {
        c = mix(GOLD, vec3(1.0), step(ray, 0.6));
        a = 1.0;
      }
      for (float i = 0.0; i < 10.0; i++) {
        float way = (i + hash(i + vWonder)) / 10.0 * TAU;
        float far = 15.0 + 20.0 * (1.0 - exp(-3.0 * t)) * (0.6 + 0.4 * hash(i * 3.1));
        vec2 at = vec2(cos(way), sin(way)) * far + vec2(0.0, 9.0 * t * t);
        vec2 off = abs(cell - floor(at) - 0.5);
        float size = t < 0.9 ? 1.0 : 0.5;
        if (max(off.x, off.y) <= size && t < 1.0 + 0.6 * hash(i * 7.7)) {
          c = off.x + off.y < 0.6 ? vec3(1.0) : GOLD;
          a = 1.0;
        }
      }
    } else if (uShine && px.x < 1.5) {
      // Little stars on its rim.
      float beat = floor(uNow * 0.7 + vWonder * 0.37);
      float k = fract(uNow * 0.7 + vWonder * 0.37);
      float way = hash(beat + vWonder * 5.0) * TAU;
      vec2 off = abs(cell - floor(vec2(cos(way), sin(way)) * 12.0) - 0.5);
      float arm = k < 0.12 ? 1.0 : k < 0.3 ? 2.0 : k < 0.42 ? 1.0 : -1.0;
      if (min(off.x, off.y) < 0.5 && max(off.x, off.y) <= arm) {
        c = vec3(1.0, 1.0, 0.94);
        a = 1.0;
      }
    }
  } else if (vOwner > 0.5 && vTaken < 0.7 && vTaken >= 0.0) {
    // A ring in the colours of who took it.
    float wide = 16.0 + 14.0 * sqrt(vTaken / 0.7);
    if (abs(r - wide) < 1.3) {
      c = owned(0.25) * 1.1;
      a = max(a, vTaken < 0.45 ? 1.0 : 0.5);
    }
  }
  if (a < 0.01) discard;
  fragColor = vec4(c, a * vShow);
}
