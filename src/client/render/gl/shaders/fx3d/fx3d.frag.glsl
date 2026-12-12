#version 300 es
precision highp float;

in vec2 vLocal;
flat in float vKind;
flat in float vAge;
flat in float vSeed;
flat in float vSize;
out vec4 fragColor;

const vec3 LIGHT = vec3(-0.5, 0.62, 0.6); // upper left, toward the viewer

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return noise(p) * 0.55 + noise(p * 2.1 + 3.7) * 0.3 + noise(p * 4.3 + 7.1) * 0.15;
}

vec4 trail() {
  float life = 1.0 - smoothstep(0.0, 1.6, vAge);
  float across = 1.0 - smoothstep(0.2, 1.0, abs(vLocal.y));
  float puff = smoothstep(0.25, 0.75,
      fbm(vec2(vLocal.x * 5.0 + vSeed * 9.0, vLocal.y * 2.5 + vAge * 1.5)));
  vec3 smoke = mix(vec3(1.0, 0.86, 0.62), vec3(0.9, 0.89, 0.92), smoothstep(0.0, 0.3, vAge));
  return vec4(smoke, across * puff * life * 0.7);
}

vec4 burst() {
  float k = vAge / 1.1;
  if (k >= 1.0) return vec4(0.0);
  float r = length(vLocal);
  // A white flash, a fireball that swells and cools, a ring of sparks.
  float ballR = mix(0.15, 0.62, sqrt(k));
  float n = fbm(vLocal * 4.0 + vSeed * 13.0 + k * 2.0);
  float ball = 1.0 - smoothstep(ballR * (0.8 + 0.3 * n), ballR * (1.05 + 0.3 * n), r);
  vec3 hot = mix(vec3(1.0, 0.98, 0.85), vec3(1.0, 0.55, 0.15), smoothstep(0.0, 0.35, k));
  vec3 col = mix(hot, vec3(0.32, 0.27, 0.28), smoothstep(0.3, 0.9, k));
  // Ball shading: lit from the upper left.
  vec2 q = vLocal / max(ballR, 1e-3);
  float nz = sqrt(max(0.0, 1.0 - dot(q, q)));
  float lit = clamp(dot(normalize(vec3(q.x, -q.y, nz)), normalize(LIGHT)), 0.0, 1.0);
  col *= 0.6 + 0.6 * lit;
  float a = ball * (1.0 - smoothstep(0.55, 1.0, k));
  float ring = 1.0 - smoothstep(0.0, 0.08, abs(r - mix(0.2, 1.0, k)));
  float sparks = step(0.82, hash(floor(vLocal * 9.0) + floor(k * 8.0))) * ring;
  a = max(a, sparks * (1.0 - k));
  col = mix(col, vec3(1.0, 0.85, 0.5), sparks * (1.0 - ball));
  float flash = (1.0 - smoothstep(0.0, 0.12, k)) * (1.0 - smoothstep(0.0, 0.9, r));
  col = mix(col, vec3(1.0), flash);
  a = max(a, flash);
  return vec4(col, a);
}

vec4 mushroom() {
  float t = vAge;
  float life = 1.0 - smoothstep(5.5, 8.0, t);
  if (life <= 0.0) return vec4(0.0);
  float g = smoothstep(0.0, 2.6, t);          // growth
  float heat = 1.0 - smoothstep(0.2, 3.6, t); // fireball to smoke
  vec2 p = vLocal;
  float rise = t * 0.05;                      // the cloud keeps rising
  vec3 L = normalize(LIGHT);
  vec3 hot = mix(vec3(0.95, 0.36, 0.1), vec3(1.0, 0.86, 0.5), heat * heat);
  vec3 smoke = vec3(0.58, 0.52, 0.5);
  vec3 col = vec3(0.0);
  float a = 0.0;

  // Stem: a thin, turbulent column, a little wider at the foot.
  float capY = mix(0.3, 1.6, g) + rise;
  float rx = mix(0.32, 0.85, g);
  float ry = rx * 0.5;
  float stemTop = capY - ry * 0.4;
  float turb = fbm(vec2(p.y * 4.0 - t * 0.8, vSeed * 3.0));
  float sw = (mix(0.06, 0.1, g) + 0.14 * exp(-max(p.y, 0.0) * 6.0) * g)
           * (0.75 + 0.5 * turb);
  float stemD = abs(p.x) / max(sw, 1e-3);
  if (p.y > -0.04 && p.y < stemTop && stemD < 1.0) {
    float nz = sqrt(max(0.0, 1.0 - stemD * stemD));
    float lit = clamp(dot(normalize(vec3(p.x / max(sw, 1e-3), 0.0, nz)), L), 0.0, 1.0);
    float up = clamp(p.y / max(stemTop, 0.01), 0.0, 1.0);
    vec3 c = mix(smoke, hot, heat * (0.6 + 0.4 * up));
    c *= (0.55 + 0.6 * lit) * (0.85 + 0.3 * fbm(p * 9.0 + t));
    float sa = (1.0 - smoothstep(0.7, 1.0, stemD)) * 0.9 * smoothstep(0.0, 0.5, t + 0.2);
    col = a > 0.0 ? mix(col, c, sa) : c;
    a = max(a, sa);
  }

  // Base surge: a dust ring rolling out along the ground.
  float sr = mix(0.15, 1.0, smoothstep(0.0, 3.5, t));
  float ground = length(vec2(p.x, p.y * 3.2)) - sr;
  float surgeN = fbm(vec2(atan(p.y * 3.2, p.x) * 3.0, t * 0.5) + vSeed * 7.0);
  float surge = (1.0 - smoothstep(0.0, 0.16, abs(ground + 0.05 * surgeN) - 0.06))
              * (1.0 - smoothstep(2.0, 5.5, t));
  if (surge > 0.0 && a < 0.01) {
    col = mix(vec3(0.66, 0.6, 0.55), hot, heat * 0.4);
    a = surge * 0.55 * (0.6 + 0.4 * surgeN);
  }

  // Cap: a boiling, rolling cloud; its underside glows longest.
  vec2 q = vec2(p.x / rx, (p.y - capY) / ry);
  float ang = atan(q.y, q.x);
  float boil = fbm(vec2(ang * 2.6 + vSeed * 5.0, t * 0.5)) - 0.5;
  float boil2 = fbm(q * 3.0 + vec2(t * 0.3, vSeed * 4.0)) - 0.5;
  float capD = length(q) - (1.0 + 0.34 * boil + 0.12 * boil2);
  if (capD < 0.08) {
    float r2 = clamp(dot(q, q), 0.0, 1.0);
    vec3 n = normalize(vec3(q.x, q.y + 0.25, sqrt(1.0 - r2) + 0.25));
    float lit = clamp(dot(n, L), 0.0, 1.0);
    float under = smoothstep(0.1, -0.9, q.y);
    // The roll: puffs lit on top, a darker band where the cloud folds under.
    float puffs = fbm(q * 5.0 + vec2(vSeed * 9.0, -t * 0.4));
    float fold = 1.0 - 0.3 * smoothstep(0.25, 0.0, abs(q.y + 0.25));
    vec3 c = mix(smoke, hot, clamp(heat * (0.9 + under * 0.6), 0.0, 1.0));
    c *= (0.45 + 0.75 * lit) * (0.75 + 0.45 * puffs) * fold;
    c += vec3(1.0, 0.5, 0.15) * under * heat * 0.45;
    float ca = 1.0 - smoothstep(-0.1, 0.08, capD);
    col = a > 0.0 ? mix(col, c, ca) : c;
    a = max(a, ca);
  }

  // The first instant: a blinding flash and a fireball rushing upward.
  float fb = 1.0 - smoothstep(0.0, 1.1, t);
  if (fb > 0.0) {
    vec2 fc = vec2(0.0, mix(0.15, capY, smoothstep(0.0, 1.1, t)));
    float fr = mix(0.35, rx, smoothstep(0.0, 1.1, t));
    float d = length(p - fc) / fr;
    float ball = 1.0 - smoothstep(0.85, 1.05, d + 0.15 * (fbm(p * 6.0 + t * 3.0) - 0.5));
    vec3 fire = mix(vec3(1.0, 0.98, 0.9), vec3(1.0, 0.5, 0.12), smoothstep(0.0, 1.0, d));
    col = a > 0.0 ? mix(col, fire, ball * fb) : fire;
    a = max(a, ball * fb);
  }
  float flash = 1.0 - smoothstep(0.0, 0.3, t);
  col = mix(col, vec3(1.0, 0.97, 0.9), flash * 0.7);
  a = max(a, flash * (1.0 - smoothstep(0.0, 1.6, length(p - vec2(0.0, 0.3)))));
  return vec4(col, a * life);
}

void main() {
  vec4 c = vKind < 0.5 ? trail() : (vKind < 1.5 ? burst() : mushroom());
  if (c.a <= 0.004) discard;
  fragColor = c;
}
