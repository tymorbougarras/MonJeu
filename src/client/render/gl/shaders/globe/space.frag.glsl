#version 300 es
precision highp float;

// What surrounds the ball: one sky for each of the game's three styles, with
// the moon, and the sun where the day really comes from. Drawn small, one
// texel for one pixel of the drawing, then enlarged without smoothing.

#include_noise

const float PI = 3.14159265;
const float TAU = 6.2831853;

uniform vec2 uView;      // texels
uniform vec2 uCentre;    // the ball, texels from the middle, y up
uniform float uBall;     // its radius, texels
uniform vec2 uPan;       // how far the sky has turned, texels
uniform float uTime;
uniform int uStyle;      // 0 atlas, 1 dossier, 2 crise
uniform vec3 uSunView;   // toward the sun, as the viewer sees it
uniform vec3 uSun;       // where it shows, texels from the middle; radius
uniform vec3 uMoon;      // same
uniform float uAir;      // the glow of the air round the ball, 0..1
uniform float uSpace;    // 0 only the flat map's background .. 1
uniform vec3 uFlat;
out vec4 fragColor;

const vec3 AMBER = vec3(1.0, 0.66, 0.22);
const vec3 INK = vec3(0.33, 0.20, 0.11);

float ring(float d, float r) {
  return step(abs(d - r), 0.5);
}

vec2 dice(vec2 c) {
  return vec2(hash31(vec3(c, 1.0)), hash31(vec3(c, 2.0)));
}

// --------------------------------------------------------------- the skies

vec3 atlasSky(vec2 f) {
  float v = clamp(length(f) / length(uView) * 2.0, 0.0, 1.0);
  vec3 c = mix(vec3(0.035, 0.075, 0.19), vec3(0.008, 0.018, 0.06), v);
  // A faint milky way, then stars of three sizes, the nearest moving most.
  vec2 far = f + floor(uPan);
  vec2 m = far * 0.0042;
  float band = exp(-pow((m.y - m.x * 0.55 - 0.12) / 0.55, 2.0));
  float dust = fbm3(vec3(m * 2.2, 3.0)) * band;
  c += vec3(0.10, 0.16, 0.34) * floor(dust * 9.0) / 9.0 * 0.55 +
       vec3(0.20, 0.10, 0.28) * pow(dust, 3.0) * 0.9;
  for (int i = 0; i < 3; i++) {
    float cell = i == 0 ? 4.0 : i == 1 ? 9.0 : 31.0;
    vec2 p = f + floor(uPan * (1.0 + float(i) * 0.4));
    vec2 g = floor(p / cell);
    float h = hash31(vec3(g, float(i)));
    float rare = i == 0 ? 0.955 - 0.05 * band : i == 1 ? 0.93 : 0.82;
    if (h < rare) continue;
    vec2 q = floor(p - g * cell - floor(cell * 0.5));
    float twinkle = 0.65 + 0.35 * sin(uTime * (1.0 + h * 3.0) + h * 80.0);
    float reach = abs(q.x) + abs(q.y);
    float on = i == 2 ? step(reach, 3.0) * step(min(abs(q.x), abs(q.y)), 0.5) *
                            (1.0 - 0.24 * reach)
                      : step(reach, 0.5);
    vec3 tint = mix(vec3(0.75, 0.86, 1.0), vec3(1.0, 0.90, 0.72), step(0.5, fract(h * 37.0)));
    c += tint * on * twinkle * (i == 0 ? 0.42 : i == 1 ? 0.75 : 1.0);
  }
  // Now and then, a shooting star.
  float turn = floor(uTime / 11.0);
  float t = fract(uTime / 11.0) * 11.0;
  if (t < 0.8) {
    vec2 from = (dice(vec2(turn, 3.0)) - 0.5) * uView * vec2(0.9, 0.7) + vec2(0.0, uView.y * 0.12);
    vec2 way = normalize(vec2(dice(vec2(turn, 9.0)).x > 0.5 ? 1.0 : -1.0, -0.55));
    vec2 q = f - from - way * t * uView.y * 0.55;
    float along = -dot(q, way);
    float off = abs(q.x * way.y - q.y * way.x);
    float tail = uView.y * 0.13;
    c += vec3(0.85, 0.93, 1.0) * step(off, 0.6) * step(0.0, along) *
         max(0.0, 1.0 - along / tail) * sin(PI * t / 0.8);
  }
  return c;
}

// An engraved chart of the sky, on old paper.
vec3 dossierSky(vec2 f, vec2 d, float r) {
  vec3 c = mix(vec3(0.88, 0.79, 0.58), vec3(0.79, 0.67, 0.44), fbm3(vec3(f * 0.012, 1.0)));
  c *= 0.94 + 0.10 * fbm3(vec3(f * 0.10, 4.0));
  c *= 1.0 - 0.30 * pow(length(f) / length(uView) * 2.0, 3.0);
  float ink = 0.0;
  float R = uBall;
  float turned = uPan.x / max(R, 1.0) * 0.35;
  ink = max(ink, ring(r, R * 1.42) * 0.55);
  ink = max(ink, ring(r, R * 1.455) * 0.55);
  ink = max(ink, ring(r, R * 1.95) * 0.35);
  ink = max(ink, ring(r, R * 2.6) * 0.3);
  float around = atan(d.y, d.x) - turned;
  if (r > R * 1.42 && r < R * 1.455) {
    ink = max(ink, step(0.80, fract(around * 72.0 / PI)) * 0.65);
  }
  if (r > R * 1.455) {
    // Twelve hours of the sky.
    float to = abs(fract(around / TAU * 12.0 + 0.5) - 0.5) * TAU / 12.0 * r;
    ink = max(ink, step(to, 0.55) * 0.28);
  }
  vec2 e = d - vec2(R * 0.55, -R * 0.25);
  ink = max(ink, step(abs(length(e * vec2(1.0, 1.55)) - R * 2.05), 0.7) * 0.35);
  // Stars, and the lines that make constellations of them.
  vec2 sky = f + floor(uPan * 0.6);
  vec2 g = floor(sky / 43.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 cell = g + vec2(x, y);
      vec2 a = floor((cell + 0.15 + 0.7 * dice(cell)) * 43.0) + 0.5;
      vec2 q = sky - a;
      float big = 1.0 + 2.0 * hash31(vec3(cell, 3.0));
      vec2 w = abs(q);
      float star = step(w.x + w.y, big) + step(min(w.x, w.y), 0.4) * step(max(w.x, w.y), big * 2.0);
      ink = max(ink, min(star, 1.0) * 0.75);
      float h = hash31(vec3(cell, 5.0));
      if (h > 0.42) {
        vec2 next = cell + (h > 0.66 ? vec2(1, 0) : h > 0.33 ? vec2(0, 1) : vec2(1, 1));
        vec2 ab = (next + 0.15 + 0.7 * dice(next)) * 43.0 - a;
        float at = clamp(dot(q, ab) / dot(ab, ab), 0.10, 0.90);
        ink = max(ink, step(length(q - ab * at), 0.55) * 0.42 * step(0.35, fract(at * 9.0)));
      }
    }
  }
  // Kept clear: the ball, the sun and the moon.
  ink *= step(R * 1.30, r) * step(uSun.z * 3.1, length(f - uSun.xy)) *
         step(uMoon.z * 1.5, length(f - uMoon.xy));
  return mix(c, INK, ink);
}

// The dial of a control room.
vec3 criseSky(vec2 f, vec2 d, float r) {
  vec3 c = mix(vec3(0.050, 0.045, 0.042), vec3(0.014, 0.013, 0.014),
               clamp(length(f) / length(uView) * 2.0, 0.0, 1.0));
  vec2 p = f + floor(uPan * 0.5);
  vec2 g = mod(p, 24.0);
  c += AMBER * step(min(g.x, g.y), 1.0) * 0.035;
  vec2 cell = floor(p / 14.0);
  float h = hash31(vec3(cell, 1.0));
  if (h > 0.86) {
    vec2 q = abs(floor(p - cell * 14.0 - 7.0));
    float big = h > 0.96 ? 2.0 : 0.0;
    c += vec3(0.95, 0.85, 0.68) * step(min(q.x, q.y), 0.5) * step(max(q.x, q.y), big) * 0.45 *
         (0.6 + 0.4 * sin(uTime * 2.0 + h * 70.0));
  }
  float R = uBall;
  float around = atan(d.y, d.x);
  c += AMBER * (ring(r, R * 1.16) * 0.45 + ring(r, R * 1.62) * 0.20 + ring(r, R * 2.15) * 0.13);
  float up = r - R * 1.16;
  if (up > 0.0 && up < 5.0) c += AMBER * step(0.82, fract(around / TAU * 120.0)) * 0.5;
  if (up > 0.0 && up < 9.0) c += AMBER * step(0.955, fract(around / TAU * 12.0 + 0.02)) * 0.8;
  // The sweep of the watch goes round.
  float sweep = fract((around + uTime * 0.5) / TAU);
  if (r > R * 1.16 && r < R * 1.62) c += AMBER * pow(sweep, 26.0) * 0.16;
  return c;
}

// ------------------------------------------------------- the moon, the sun

vec3 moonStone(vec2 q) {
  vec3 n = vec3(q, sqrt(max(0.0, 1.0 - dot(q, q))));
  float seas = fbm3(n * 3.2 + 2.0);
  float a = 0.80 - 0.28 * step(0.52, seas) - 0.10 * step(0.66, noise3(n * 7.0 + 5.0)) +
            0.10 * step(0.80, noise3(n * 11.0));
  float l = clamp(dot(n, uSunView) * 1.6 + 0.05, 0.0, 1.0);
  l = floor(l * 5.0 + 0.5) / 5.0;
  return vec3(0.93, 0.92, 0.88) * a * (0.15 + 0.85 * l);
}

vec3 withMoon(vec3 c, vec2 f) {
  if (uMoon.z <= 0.0) return c;
  vec2 to = f - uMoon.xy;
  float far = length(to);
  float R = uMoon.z;
  bool on = far < R;
  vec3 stone = on ? moonStone(to / R) : vec3(0.0);
  if (uStyle == 1) {
    if (on) {
      float grey = dot(stone, vec3(0.333));
      float hatch = abs(fract((f.x + f.y) / 3.0) - 0.5) * 2.0;
      c = mix(vec3(0.93, 0.86, 0.68), vec3(0.30, 0.19, 0.11), step(grey * 1.35, hatch * 0.9));
    }
    c = mix(c, vec3(0.28, 0.17, 0.09), ring(far, R) + ring(far, R * 1.32) * 0.5);
    return c;
  }
  if (on) return stone * (uStyle == 2 ? vec3(1.0, 0.93, 0.80) : vec3(1.0));
  c += (uStyle == 0 ? vec3(0.45, 0.55, 0.85) : vec3(0.5, 0.4, 0.2)) *
       floor(exp(-(far / R - 1.0) * 2.6) * 7.0) / 7.0 * 0.22;
  if (uStyle == 2) {
    float quarter = abs(fract(atan(to.y, to.x) / (0.5 * PI)) - 0.5);
    c += AMBER * ring(far, R * 1.55) * step(0.25, quarter) * 0.8;
  }
  return c;
}

// The sun of old maps: a face, and rays that wave.
vec3 engravedSun(vec3 c, vec2 q, float far, float S) {
  vec3 gold = vec3(0.80, 0.55, 0.20);
  vec3 ink = vec3(0.30, 0.18, 0.09);
  float a = atan(q.y, q.x) + uTime * 0.02;
  float ray = abs(fract(a / TAU * 16.0) - 0.5) * 2.0;
  float wave = sin(far * 0.32 + floor(a / TAU * 16.0) * PI) * 0.12;
  float tip = S * (1.25 + 1.15 * clamp(1.0 - abs(ray + wave * step(0.5, fract(a / TAU * 8.0))), 0.0, 1.0));
  if (far < tip && far > S * 1.12) {
    c = mix(gold * 1.12, ink, step(tip - 1.5, far) * 0.8 + step(0.86, ray) * 0.3);
  }
  if (far < S) {
    c = mix(vec3(0.93, 0.72, 0.33), gold, smoothstep(0.3, 1.0, far / S));
    float hatch = abs(fract((q.x - q.y) / 3.0) - 0.5) * 2.0;
    c = mix(c, ink, step(0.7, hatch) * step(0.2, (q.x - q.y) / S * 0.6) * 0.5);
    vec2 e = vec2(abs(q.x), q.y) / S;
    float blink = step(0.985, fract(uTime / 6.0)) * 3.0;
    float eye = step(length((e - vec2(0.34, 0.18)) * vec2(1.0, 1.9 + blink)), 0.15);
    float smile = step(abs(length(e) - 0.55), 0.05) * step(q.y / S, -0.36);
    float nose = step(e.x, 0.05) * step(abs(e.y + 0.08), 0.17);
    c = mix(c, ink, min(1.0, eye + smile + nose));
  }
  return mix(c, ink, ring(far, S) + ring(far, S * 1.12) * 0.8);
}

vec3 withSun(vec3 c, vec2 f) {
  if (uSun.z <= 0.0) return c;
  vec2 q = f - uSun.xy;
  float far = length(q);
  float S = uSun.z;
  if (uStyle == 1) return engravedSun(c, q, far, S);
  if (uStyle == 2) {
    S *= 0.75;
    c += vec3(1.0, 0.62, 0.18) * exp(-far / S * 0.7) * 0.45;
    if (far < S) return vec3(1.0, 0.86, 0.55);
    float dash = step(0.5, fract(atan(q.y, q.x) / TAU * 24.0));
    float cross_ = step(min(abs(q.x), abs(q.y)), 0.5) * step(S * 1.9, far) * step(far, S * 2.9);
    return c + AMBER * (ring(far, S * 1.7) + ring(far, S * 2.4) * 0.5 * dash + cross_ * 0.8);
  }
  float out_ = max(0.0, far - S) / S;
  c += vec3(1.0, 0.80, 0.48) * (exp(-out_ * 0.85) * 0.55 + 0.16 * exp(-far / S * 0.22));
  float a = atan(q.y, q.x) + uTime * 0.01;
  float rays = pow(abs(cos(a * 4.0 + 0.4)), 60.0) * exp(-far / S * 0.55) +
               pow(abs(cos(a * 4.0 + 1.18)), 90.0) * exp(-far / S * 0.8) * 0.6;
  c += vec3(1.0, 0.86, 0.6) * floor(rays * 6.0) / 6.0 * 0.8;
  if (far < S) c = vec3(1.0, 0.985, 0.90);
  return mix(c, vec3(1.0, 0.86, 0.52), step(abs(far - S), 1.0) * 0.7);
}

// The air round the ball, bright on the side of the sun.
vec3 withAir(vec3 c, vec2 d, float r) {
  float x = (r - uBall) / uBall;
  if (x < -0.03 || uAir <= 0.0) return c;
  if (uStyle == 1) {
    c = mix(c, vec3(0.20, 0.12, 0.07), exp(-max(0.0, x) * 70.0) * 0.75 * uAir);
    // The ball's shadow on the paper.
    float under = length(d - vec2(0.075, -0.087) * uBall);
    return c * (1.0 - 0.26 * uAir * smoothstep(uBall * 1.16, uBall * 0.95, under));
  }
  x = max(0.0, x);
  if (uStyle == 2) return c + vec3(1.0, 0.62, 0.2) * (exp(-x * 60.0) * 0.75 + exp(-x * 11.0) * 0.14) * uAir;
  float to = dot(d / max(r, 1.0), uSunView.xy) + uSunView.z * 0.7;
  float lit = smoothstep(-0.35, 0.8, to);
  return c + mix(vec3(0.10, 0.20, 0.60), vec3(0.38, 0.72, 1.0), lit) *
                 (exp(-x * 34.0) * 0.85 + exp(-x * 8.0) * 0.26) * (0.22 + 0.95 * lit) * uAir;
}

void main() {
  vec2 f = gl_FragCoord.xy - uView * 0.5;
  vec2 d = f - uCentre;
  float r = length(d);
  vec3 c;
  // Hidden behind the ball: nothing to work out.
  if (uAir > 0.5 && r < uBall * 0.95) {
    c = vec3(0.0);
  } else {
    c = uStyle == 0 ? atlasSky(f) : uStyle == 1 ? dossierSky(f, d, r) : criseSky(f, d, r);
    c = withMoon(c, f);
    c = withSun(c, f);
    c = withAir(c, d, r);
  }
  fragColor = vec4(mix(uFlat, c, uSpace), 1.0);
}
