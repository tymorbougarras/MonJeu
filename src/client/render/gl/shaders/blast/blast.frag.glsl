#version 300 es
precision highp float;

// SovNation blasts: every explosion in one hand. Whole pixels on the map's
// own grid, few colours, dithering instead of gradients, and nothing fades:
// it breaks up into pixels. Output is premultiplied (alpha 0 adds light).

uniform float uPixel; // side of one drawn pixel, in tiles
uniform float uDetail; // 0 on the lowest quality: no clouds of dust

in vec2 vWorld;
flat in vec2 vCenter;
flat in float vSize;
flat in float vSeed;
flat in float vKind;
flat in float vAge;
flat in float vLife;
flat in float vAngle;
flat in vec3 vTint;
out vec4 fragColor;

#include_ramp

const vec3 CREAM = vec3(1.0, 0.96, 0.86);
const vec3 WARM = vec3(1.0, 0.62, 0.28);

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// 4x4 ordered dither, 0..1 (exclusive), fixed to the map's pixels.
float bayer(ivec2 p) {
  int x = p.x & 3, y = p.y & 3;
  int a = x ^ y;
  int v = ((a & 1) << 3) | ((y & 1) << 2) | ((a >> 1) << 1) | (y >> 1);
  return (float(v) + 0.5) / 16.0;
}

// Light laid over the map in a few flat bands.
vec4 light(vec3 c, float amount, float d) {
  float q = floor(amount * 5.0 + 0.25 + d * 0.5) / 5.0;
  return vec4(c * max(q, 0.0), 0.0);
}
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }
vec4 solid(vec3 c, float a) { return vec4(c * a, a); }

// ---- 0: the ground under a bomb: flash, fire, wave. vTint.r: how much it
// lights the land around ----
vec4 ground(vec2 p, float d) {
  float t = vAge;
  float r = length(p);
  float big = noise(p * 3.2 + vSeed * 31.0);
  float fine = noise(p * 8.5 * max(1.0, vSize / 34.0) + vSeed * 57.0);
  float rough = big * 0.6 + fine * 0.4;
  vec4 o = vec4(0.0);

  // The land all around lights up, then sinks back.
  float glow = exp(-t * 1.5) * smoothstep(2.2, 0.1, r);
  o = light(WARM, glow * 0.95 * vTint.r, d);

  // The wave: a hard cream front, light then torn dust rolling behind it.
  float front = 1.95 * (1.0 - exp(-1.9 * t));
  float thin = max(0.07 * (1.0 - t * 0.35), uPixel / vSize);
  float behind = front - r;
  float worn = 1.0 - smoothstep(0.7, 2.1, t);
  if (behind > 0.0) {
    o += light(vec3(1.0, 0.8, 0.55), max(0.0, 1.0 - behind / 0.42) * worn * 0.55 * vTint.r, 0.5);
    float roll = noise(vec2(atan(p.y, p.x) * 5.0, (behind - t * 0.35) * 5.0 + vSeed * 20.0));
    if (uDetail > 0.5 && behind < 0.75 &&
        roll * 0.75 + fine * 0.35 + (d - 0.5) * 0.12 > 0.42 + behind * 0.75 + (1.0 - worn) * 0.6) {
      vec3 dust = fine > 0.55 ? vec3(0.9, 0.81, 0.68) : vec3(0.7, 0.6, 0.52);
      o = over(solid(dust, 0.72), o);
    }
  }
  if (abs(behind) < thin && worn * 1.2 > 0.25 + big * 0.6) {
    o = over(solid(CREAM, 0.95), o);
  }

  // The fire on the ground: a ragged ball that eats itself from holes.
  float ball = 0.98 * sqrt(clamp(t / 0.5, 0.0, 1.0));
  float cool = smoothstep(0.2, 2.3, t);
  float edge = ball * (0.72 + rough * 0.52);
  if (r < edge) {
    float in01 = r / max(edge, 0.01);
    float left = 1.0 - in01 * 0.45 - cool * 1.25 + (rough - 0.5) * 0.75 + (d - 0.5) * 0.1;
    if (left > 0.0) {
      float k = 0.8 - left * 0.8 + in01 * 0.12 + (d - 0.5) * 0.14;
      o = over(solid(fireStep(clamp(k, 0.0, 0.8)), 1.0), o);
    }
  }
  // The flash: white, short, no wider than the bomb's own reach.
  float white = (0.35 + t * 6.0) * (0.4 + 0.6 * vTint.r);
  if (t < 0.17 && r < white * (0.82 + d * 0.18)) {
    o = solid(r < white * 0.86 ? vec3(1.0, 0.995, 0.97) : fireStep(0.2), 1.0);
  }
  return o;
}

// A heap of puffs: nearest one wins; xy its normal, z how deep inside.
void puff(vec2 p, vec2 c, float r, inout vec3 best) {
  vec2 q = (p - c) / r;
  float m = 1.0 - dot(q, q);
  if (m > best.z) best = vec3(q, m);
}

vec4 cloud(vec2 p, float d) {
  float t = vAge;
  float up = 1.0 - exp(-0.95 * t);        // how far it has climbed
  float wide = 0.36 + 0.56 * (1.0 - exp(-0.75 * t));
  float top = 0.18 + 1.66 * up + t * 0.02;
  float pick = floor(vSeed * 97.0);
  // The whole of it boils: every edge is pushed about.
  vec2 boil = vec2(noise(p * 5.5 + vec2(vSeed * 40.0, -t * 0.9)),
                   noise(p * 5.5 + vec2(-t * 0.5, vSeed * 70.0))) - 0.5;
  vec2 b = p + boil * 0.17;
  vec3 best = vec3(0.0);

  // Cap: two crowns of puffs, the lower one wider and curling under.
  for (int i = 0; i < 9; i++) {
    float f = (float(i) - 4.0) / 4.0;
    float n = hash(vec2(float(i), pick));
    float bob = sin(t * 0.8 + n * 6.28) * 0.025;
    puff(b, vec2(f * wide * 0.98, top - wide * (0.1 + 0.1 * n) - f * f * wide * 0.12 + bob),
         wide * (0.27 + 0.1 * n) * (1.0 - 0.22 * f * f), best);
  }
  for (int i = 0; i < 7; i++) {
    float f = (float(i) - 3.0) / 3.0;
    float n = hash(vec2(float(i) + 11.0, pick));
    puff(b, vec2(f * wide * 0.66, top + wide * (0.2 + 0.1 * n) * (1.0 - f * f * 0.55)),
         wide * (0.3 + 0.12 * n), best);
  }
  float cap = best.z;

  // Stem, thick at the foot, with a collar half way up.
  float bodyY = clamp(b.y / max(top, 0.01), 0.0, 1.0);
  float stem = (0.12 + 0.2 * pow(1.0 - bodyY, 2.4) + 0.16 * pow(bodyY, 5.0)) *
               (0.55 + 0.45 * up);
  if (b.y > -0.02 && b.y < top && cap <= 0.0) {
    float q = b.x / stem;
    float m = 1.0 - q * q;
    if (m > best.z) best = vec3(q, 0.15 * sin(b.y * 26.0 - t * 3.0), m * 0.8);
  }
  float collar = top * 0.55;
  if (up > 0.45) {
    float cw = 0.3 * smoothstep(0.45, 0.85, up);
    for (int i = 0; i < 5; i++) {
      float f = (float(i) - 2.0) / 2.0;
      puff(b, vec2(f * cw, collar - f * f * 0.02), cw * 0.3 * (1.0 - 0.35 * abs(f)), best);
    }
  }
  // Skirt: dust rolling out along the ground, one low bank.
  float skirt = 0.35 + 0.8 * (1.0 - exp(-1.1 * t));
  for (int i = 0; i < 11; i++) {
    float f = (float(i) - 5.0) / 5.0;
    float n = hash(vec2(float(i) + 20.0, pick));
    puff(b, vec2(f * skirt, 0.02 - (1.0 - f * f) * 0.1 + n * 0.05),
         (0.1 + 0.09 * n) * (1.0 - 0.35 * f * f) * (0.7 + 0.5 * up), best);
  }
  if (best.z <= 0.02) return vec4(0.0);

  float grain = noise(p * 13.0 * max(1.0, vSize / 30.0) + vec2(vSeed * 40.0, -t * 1.2)) - 0.5;
  float lit = 0.52 - best.x * 0.3 + best.y * 0.42 + best.z * 0.16;
  float shade = clamp(lit + grain * 0.5 + (d - 0.5) * 0.16, 0.0, 1.0);
  // Fire from below: the underside and the stem stay hot longest.
  float under = clamp(0.45 - best.y * 0.6, 0.0, 1.0);
  float heat = 1.0 - smoothstep(0.35, 3.2 + under * 3.0, t + (1.0 - under) * 0.7);
  vec3 c;
  if (heat + grain * 0.35 > 0.2 + shade * 0.32 + (d - 0.5) * 0.12) {
    c = fireStep(clamp((1.0 - heat) * 0.62 + (1.0 - shade) * 0.42, 0.0, 0.8));
  } else {
    c = smokeStep(1.0 - shade);
  }
  // It is torn away from the thin parts in, foot first.
  float gone = smoothstep(0.5, 1.0, vLife) * 1.5;
  float holds = best.z * 0.55 + (grain + 0.5) * 0.55 + bodyY * 0.25 + d * 0.12;
  if (gone > holds) return vec4(0.0);
  return solid(c, vLife > 0.55 ? 0.88 : 1.0);
}

// ---- 2: a ship, a plane, a building, a shell ----
vec4 burst(vec2 p, float d) {
  float k = vLife;
  float r = length(p);
  vec2 q = p - vec2(0.0, k * 0.45); // the smoke climbs
  float rq = length(q);
  float n = noise(q * 3.6 + vSeed * 50.0) - 0.5;
  vec4 o = light(WARM, (1.0 - smoothstep(0.0, 0.4, k)) * smoothstep(1.45, 0.2, r) * 0.8, d);
  float ring = 0.3 + 1.05 * sqrt(k);
  if (k < 0.4 && abs(r - ring) < max(0.05, uPixel / vSize) && d > k * 2.2) {
    o = over(solid(CREAM, 0.9), o);
  }
  float ball = mix(0.3, 0.82, sqrt(k)) * (1.0 + n * 0.7);
  if (rq < ball) {
    float hollow = smoothstep(0.45, 0.95, k);
    float gone = smoothstep(0.55, 1.0, k) * 1.2;
    float m = 1.0 - rq / ball;
    if (gone < d * 0.6 + m * 0.6) {
      float kk = k * 1.15 + (1.0 - m) * 0.32 + n * 0.3 + (d - 0.5) * 0.15;
      o = over(solid(kk < 0.86 ? fireStep(kk) : smokeStep(hollow + n), k > 0.6 ? 0.8 : 1.0), o);
    }
  }
  if (k < 0.09 && r < 0.75) o = solid(vec3(1.0, 0.99, 0.95), 1.0);
  return o;
}

// ---- 3: water thrown up, and its rings ----
vec4 splash(vec2 p, float d) {
  float k = vLife;
  float r = length(p);
  vec4 o = vec4(0.0);
  float thin = max(0.035, uPixel / vSize * 0.6);
  for (int i = 0; i < 3; i++) {
    float kk = k * 1.3 - float(i) * 0.2;
    float torn = noise(vec2(atan(p.y, p.x) * 3.0 + vSeed * 30.0, float(i) * 7.0));
    if (kk > 0.0 && kk < 1.0 && abs(r - (0.15 + kk * 1.0)) < thin && 1.05 - kk > torn * 0.95) {
      o = solid(kk < 0.4 ? vec3(0.96, 0.98, 1.0) : vec3(0.68, 0.81, 0.92), 0.85);
    }
  }
  // Jets: a tall one and its neighbours, thin, breaking into drops on top.
  for (int i = 0; i < 5; i++) {
    float f = float(i) - 2.0;
    float n = hash(vec2(float(i) + 3.0, floor(vSeed * 97.0)));
    float kk = clamp((k - n * 0.05) / (0.62 - abs(f) * 0.09), 0.0, 1.0);
    float h = (1.35 - abs(f) * 0.3 + n * 0.2) * sin(kk * 3.1416);
    if (h <= 0.0 || kk >= 1.0) continue;
    float x = f * 0.13 + f * 0.2 * p.y;
    float at = clamp(p.y / h, 0.0, 1.0);
    float w = max(uPixel / vSize * 0.55, 0.075 * (1.15 - at));
    if (p.y < 0.0 || p.y > h || abs(p.x - x) > w) continue;
    if (at > 0.55 && noise(vec2(p.y * 14.0 - k * 20.0, float(i) * 5.0)) < at - 0.4) continue;
    o = solid(p.x - x > w * 0.1 ? vec3(0.72, 0.85, 0.95) : vec3(0.97, 0.99, 1.0), 0.95);
  }
  return o;
}

// ---- 4: the sea closing over what went down: a dark eye, arms of foam
// turning into it, then rings that spread and are gone ----
vec4 whirl(vec2 p, float d) {
  float k = vLife;
  p.y *= 1.25;
  float r = length(p);
  float a = atan(p.y, p.x);
  vec4 o = vec4(0.0);
  float px = uPixel / vSize;
  float wide = 0.45 + 0.5 * smoothstep(0.0, 0.3, k);
  float left = 1.0 - smoothstep(0.35, 0.85, k);
  float eye = 0.34 * smoothstep(0.0, 0.2, k) * (1.0 - smoothstep(0.3, 0.7, k));
  if (r < eye) {
    o = solid(vec3(0.05, 0.12, 0.2), floor((1.0 - r / eye) * 3.0 + d) / 3.0 * 0.6);
  }
  float arm = fract(a / 6.28318 * 3.0 + r * 2.6 + k * 4.0);
  float torn = noise(vec2(a * 3.0 + k * 9.0, r * 9.0 + vSeed * 30.0));
  if (r < wide && r > eye * 0.7 && arm < 0.42 * left && torn > 0.3 + 0.4 * (r / wide)) {
    o = solid(arm < 0.16 ? vec3(0.96, 0.98, 1.0) : vec3(0.68, 0.81, 0.92), 0.85);
  }
  for (int i = 0; i < 2; i++) {
    float kk = (k - 0.5 - float(i) * 0.14) * 2.0;
    if (kk > 0.0 && kk < 1.0 && abs(r - (0.12 + kk)) < px * 0.7 &&
        1.0 - kk > noise(vec2(a * 4.0, float(i) * 9.0 + vSeed * 20.0))) {
      o = solid(vec3(0.76, 0.87, 0.95), 0.75);
    }
  }
  return o;
}

// ---- 5: a wave of a country's colour. vAngle 1: the line alone ----
vec4 nova(vec2 p, float d) {
  float k = vLife;
  float r = length(p);
  float front = 1.1 * (1.0 - pow(1.0 - k, 2.6));
  float left = 1.0 - smoothstep(0.3, 1.0, k);
  float px = uPixel / vSize;
  float thin = clamp(0.03 * left, px * 0.75, px * 1.6);
  float behind = front - r;
  float torn = noise(vec2(atan(p.y, p.x) * 4.0 + vSeed * 20.0, r * 5.0));
  vec4 o = vec4(0.0);
  if (vAngle < 0.5 && behind > 0.0 && behind < 0.55) {
    o = light(vTint, (1.0 - behind / 0.55) * left * 0.5, 0.5);
  }
  if (abs(behind) < thin && left * 1.3 > torn) {
    o = solid(mix(vTint, vec3(1.0), 0.45), 0.95);
  } else if (abs(behind - thin * 3.2) < px * 0.5 && left > torn) {
    o = solid(mix(vTint, vec3(1.0), 0.15), 0.8);
  }
  return o;
}

// ---- 13: seen from afar, hardly there up close: wide quiet ripples round a
// place that stays clear. vAngle: the share of the size left clear ----
vec4 beacon(vec2 p, float d) {
  float r = length(p);
  if (r < vAngle || r > 1.0) return vec4(0.0);
  // The farther the camera, the plainer it gets.
  float far = clamp(log2(uPixel * 2.0) / 2.5, 0.0, 1.0);
  float px = uPixel / vSize;
  float out01 = (r - vAngle) / (1.0 - vAngle);
  float edge = smoothstep(0.0, 0.18, out01) * (1.0 - smoothstep(0.45, 1.0, out01));
  float whole = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.7, 1.0, vLife));
  vec3 tint = mix(vTint, vec3(1.0), 0.35);
  vec4 o = vec4(0.0);
  for (int i = 0; i < 3; i++) {
    float t = vAge / 2.6 - float(i) / 3.0;
    if (t < 0.0) continue;
    float behind = vAngle + fract(t) * (1.0 - vAngle) * 1.3 - r;
    if (behind < 0.0 || behind > 0.3) continue;
    float a = (1.0 - behind / 0.3) * edge * whole;
    // Three flat steps, no grain: it must not catch the eye.
    float veil = ceil(a * 3.0 - 0.15) / 3.0;
    o = over(solid(tint, max(veil, 0.0) * mix(0.07, 0.13, far)), o);
    if (behind < px) o = over(solid(tint, a * mix(0.18, 0.38, far)), o);
  }
  return o;
}

// ---- 6: an atom bomb's dome: a half globe of fire on the ground, plates
// of ash closing over it, then a bank of smoke rolling out from its foot ----
vec4 dome(vec2 p, float d) {
  float t = vAge;
  float R = 0.92 * (1.0 - exp(-3.4 * t)) + 0.05 * t;
  vec4 o = vec4(0.0);

  // The bank of smoke, far side first; the near side goes over the dome.
  float roll = 0.5 + 1.25 * (1.0 - exp(-0.85 * max(0.0, t - 0.55)));
  vec3 back = vec3(0.0), front = vec3(0.0);
  vec2 boil = vec2(noise(p * 6.0 + vec2(vSeed * 40.0, -t)),
                   noise(p * 6.0 + vec2(t * 0.7, vSeed * 70.0))) - 0.5;
  vec2 b = p + boil * 0.24;
  if (t > 0.55) {
    float pick = floor(vSeed * 97.0);
    for (int i = 0; i < 26; i++) {
      float n = hash(vec2(float(i), pick));
      float a = (float(i) + n * 0.7) * 0.24166;
      float wide = roll * (0.93 + 0.14 * hash(vec2(float(i) + 50.0, pick)));
      vec2 c = vec2(cos(a) * wide, sin(a) * wide * 0.46 + 0.05);
      float r = (0.16 + 0.12 * n) * min(1.0, (t - 0.55) * 2.0) * (1.0 + t * 0.05);
      if (sin(a) > 0.0) puff(b, c, r, back); else puff(b, c, r, front);
    }
  }
  float gone = smoothstep(0.3, 1.0, vLife) * 1.6;
  float clump = noise(p * 3.4 + vec2(vSeed * 13.0, t * 0.2));
  float grain = noise(p * 13.0 * max(1.0, vSize / 30.0) + vec2(vSeed * 40.0, -t)) - 0.5;
  for (int side = 0; side < 2; side++) {
    if (side == 1) {
      // The dome itself: round above, a flat foot below.
      vec2 q = p / max(R, 0.01);
      if (q.y < 0.0) q.y *= 2.3;
      float r2 = dot(q, q);
      if (r2 < 1.0) {
        float z = sqrt(1.0 - r2);
        vec2 skin = q / (0.45 + z) * 3.4 + vSeed * 20.0;
        float plate = noise(skin + vec2(0.0, -t * 0.5));
        float crack = abs(plate - 0.5) * 2.0;           // 0 on the seams
        float cool = smoothstep(0.25, 2.8, t);
        // Eaten away from the top, plate by plate, still burning.
        float open = smoothstep(1.35, 2.7, t) * 1.9;
        if (open < plate * 0.6 + (1.0 - max(q.y, 0.0)) * 0.55 + d * 0.12) {
          float rim = 1.0 - z;
          float k = cool * 0.75 + rim * 0.22 + crack * cool * 0.55 + (d - 0.5) * 0.1 + grain * 0.12;
          o = solid(fireStep(clamp(k, 0.0, 0.84)), 1.0);
        }
      }
      // A halo of vapour round its waist, for a moment.
      float h = (t - 0.18) / 0.95;
      if (h > 0.0 && h < 1.0) {
        vec2 e = vec2(p.x, (p.y - R * 0.42) * 3.6) / (R * (0.95 + h * 0.75));
        float ring = abs(length(e) - 1.0);
        if (ring < 0.085 * (1.0 - h * 0.5) && 1.15 - h > d * 0.9 &&
            (p.y < R * 0.42 || abs(p.x) > R * 0.86)) {
          o = over(solid(vec3(0.98, 0.95, 0.9), 0.9), o);
        }
      }
    }
    vec3 best = side == 0 ? back : front;
    if (best.z > 0.03 && gone < best.z * 0.45 + (grain + 0.5) * 0.35 + clump * 0.75 + d * 0.12) {
      float shade = clamp(0.55 - best.x * 0.3 + best.y * 0.42 + best.z * 0.16 + grain * 0.5 + (d - 0.5) * 0.16, 0.0, 1.0);
      // Lit from inside while the dome burns.
      float warm = exp(-max(0.0, t - 0.6) * 0.95);
      vec3 c = warm + grain * 0.4 > 0.42 + shade * 0.25
                 ? fireStep(clamp(0.18 + (1.0 - shade) * 0.5 + (1.0 - warm) * 0.3, 0.0, 0.8))
                 : smokeStep(1.0 - shade);
      o = over(solid(c, 0.95), o);
    }
  }
  return o;
}

// ---- 7: a MIRV's warhead: a spear of light out of the sky, and the ground
// thrown up in blades of fire ----
vec4 lance(vec2 p, float d) {
  float t = vAge;
  vec4 o = vec4(0.0);
  float px = uPixel / vSize;
  float r = length(vec2(p.x, p.y * 1.5));
  float hit = t - 0.13;

  // The spear: a hairline first, then the column, then rising shards.
  float down = 5.0 * (1.0 - clamp(t / 0.13, 0.0, 1.0));
  if (p.y > down && t < 0.9) {
    float w = hit < 0.0 ? px * 0.6 : 0.05 + 0.2 * exp(-7.0 * hit);
    w *= 1.0 + 0.9 * exp(-p.y * 2.6);
    float x = abs(p.x);
    float torn = noise(vec2(p.x * 26.0 + vSeed * 40.0, p.y * 1.5 - t * 9.0));
    float left = 1.0 - smoothstep(0.12, 0.72, hit);
    float high = 1.0 - smoothstep(1.6, 4.9, p.y);
    if (hit < 0.0 || torn < left * 1.15 * (0.35 + 0.65 * high)) {
      if (x < w * 0.45) o = solid(vec3(1.0, 0.99, 0.95), 1.0);
      else if (x < w) o = solid(fireStep(0.2 + hit * 0.5), 0.95);
      else if (x < w * 2.4) o = light(WARM, 0.55 * left * high * (1.0 - (x - w) / (w * 1.4)), d);
    }
  }
  if (hit < 0.0) return o;

  // Light on the land around, and a bar of it along the ground.
  o = over(o, light(WARM, exp(-hit * 3.4) * smoothstep(1.6, 0.1, r) * 0.7, d));
  if (abs(p.y) < px * 1.1 && abs(p.x) < 1.7 * exp(-hit * 4.5)) {
    o = over(solid(vec3(1.0, 0.97, 0.86), 1.0), o);
  }
  // Blades: each direction goes as far as its own strength.
  float a = atan(p.y * 1.5, p.x);
  // A great one has more of them, forked, and torn along their length.
  float great = clamp(vSize / 18.0, 1.0, 5.0);
  float fork = a + (great - 1.0) * 0.05 * (noise(p * 9.0 + vSeed * 30.0) - 0.5);
  float blade = noise(vec2(fork * (3.8 + 0.8 * great) + vSeed * 50.0, vSeed * 9.0)) * 0.75 +
                noise(vec2(fork * (7.0 + 4.0 * great), vSeed * 23.0)) * 0.35;
  blade = 0.18 + 1.05 * blade * blade * (1.0 + 0.35 * step(0.0, p.y));
  float torn2 = (great - 1.0) * 0.1 * (noise(vec2(r * 26.0 - t * 5.0, fork * 30.0)) + 0.4);
  float reach = blade * (1.0 - exp(-9.0 * hit));
  float cool = smoothstep(0.05, 1.05, hit);
  if (r < reach && r > reach * smoothstep(0.35, 1.25, hit) &&
      1.0 - cool * 0.6 - r / max(reach, 0.01) * 0.45 > torn2) {
    float k = cool * 0.62 + 0.42 * r / max(reach, 0.01) + (d - 0.5) * 0.14;
    o = over(solid(fireStep(clamp(k, 0.0, 0.84)), 1.0), o);
  }
  // A thin fast wave.
  float ring = 1.55 * (1.0 - exp(-4.2 * hit));
  if (abs(r - ring) < px * 0.8 && exp(-hit * 1.8) > noise(vec2(a * 5.0, vSeed * 70.0)) * 0.95) {
    o = over(solid(CREAM, 0.9), o);
  }
  return o;
}

// ---- 8: the ground split open, glowing. The cracks are the map's own, so
// that neighbouring warheads open one single web across a country ----
vec4 molten(vec2 w, vec2 p, float d) {
  float r = length(p);
  if (r > 1.0) return vec4(0.0);
  vec2 g = w / 7.5;
  vec2 i = floor(g);
  float f1 = 9.0, f2 = 9.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = i + vec2(x, y);
      vec2 at = c + vec2(hash(c), hash(c + 71.0));
      float q = distance(g, at);
      if (q < f1) { f2 = f1; f1 = q; } else if (q < f2) f2 = q;
    }
  }
  float k = vLife;
  float open = smoothstep(0.0, 0.035, k) * (1.0 - smoothstep(0.35, 1.0, k));
  float gap = f2 - f1;
  float wide = (0.24 - 0.2 * r * r) * open * (0.7 + 0.6 * noise(w * 0.35));
  float heat = 0.12 + k * 0.62 + r * 0.22 + (d - 0.5) * 0.12;
  // It breathes while it cools.
  heat += 0.09 * sin(vAge * 3.2 + noise(w * 0.12) * 12.0);
  if (gap < wide) return solid(fireStep(clamp(heat + gap / max(wide, 0.01) * 0.25, 0.0, 0.84)), 1.0);
  if (gap < wide * 2.4 && open > 0.2) return light(vec3(1.0, 0.45, 0.2), 0.32 * open * (1.0 - r), d);
  return vec4(0.0);
}

// ---- 9: before a bomb falls: the land holds its breath under a shadow,
// rings close on the place, a point of light grows over it. vAngle 1: the
// last instant, when all the light is drawn back into that point ----
vec4 omen(vec2 p, float d) {
  vec3 warm = vTint.b > vTint.r ? vTint : WARM; // a cold one has a cold light
  float k = vLife;
  float px = uPixel / vSize;
  float r = length(p);
  bool last = vAngle > 0.5;
  vec4 o = vec4(0.0);
  float dim = (last ? 1.0 - k * 0.4 : smoothstep(0.0, 0.6, k)) * smoothstep(1.0, 0.35, r);
  dim = floor(dim * 4.0 + d) / 4.0;
  if (dim > 0.0) o = solid(vec3(0.07, 0.035, 0.09), dim * 0.5);
  float a = atan(p.y, p.x);
  if (last) {
    float front = 0.62 * (1.0 - k) * (1.0 - k);
    if (r < front && r > front - 0.16 * (1.0 - k)) o = over(light(warm, 0.8, d), o);
    if (abs(r - front) < px) o = solid(CREAM, 1.0);
  } else {
    // Three broken rings, each turning its own way, closing one by one.
    for (int i = 0; i < 3; i++) {
      float kk = clamp(k * 1.55 - float(i) * 0.26, 0.0, 1.0);
      if (kk <= 0.0 || kk >= 1.0) continue;
      float ring = 0.98 * (1.0 - kk * kk * (3.0 - 2.0 * kk));
      float turn = fract(a * (12.0 - float(i) * 3.0) / 6.28318 + vAge * (i == 1 ? -0.35 : 0.25));
      if (abs(r - ring) < px * (0.6 + kk * 0.5) && turn < 0.4 + kk * 0.6 && kk * 4.0 > d) {
        o = solid(mix(vTint, CREAM, kk * 0.6), 0.95);
      }
    }
    // Marks at the four winds, drawing in with the last ring.
    float arm = 0.98 - 0.72 * k;
    vec2 q = abs(p);
    if (min(q.x, q.y) < px * 0.55 && max(q.x, q.y) > arm && max(q.x, q.y) < arm + 0.12) {
      o = solid(vTint, 0.95);
    }
  }
  // The point: a star with four long rays, and its light coming down.
  float near = last ? 1.0 + k : k * k * k;
  vec2 q = abs(p);
  float ray = near * 0.34 * (0.85 + 0.15 * sin(vAge * 21.0));
  if ((q.x < px * 0.6 && q.y < ray) || (q.y < px * 0.6 && q.x < ray * 1.5) ||
      r < near * 0.05) {
    o = solid(vec3(1.0, 0.99, 0.94), 1.0);
  } else {
    o += light(warm, near * 0.55 * smoothstep(0.5, 0.0, r), d);
    // Its shaft, thin, lost in the sky.
    float shaft = max(px * 0.6, 0.012 + 0.016 * near);
    float far = smoothstep(2.6, 0.1, p.y);
    if (p.y > 0.0) {
      if (q.x < shaft * far) o += light(CREAM, near * 0.95 * far, d);
      else if (q.x < shaft * 3.2) o += light(warm, near * 0.45 * far * (1.0 - q.x / (shaft * 3.2)), d);
    }
  }
  return o;
}

// ---- 10: a parachute seen from above, as planes are: its panels in two
// colours, swinging, its shadow drawing in; then the cloth falls to one side
// and uncovers the man ----
vec4 canopy(vec2 p, float d) {
  float k = vLife;
  float px = uPixel / vSize;
  float fall = clamp(k / 0.74, 0.0, 1.0);
  float down = smoothstep(0.74, 0.82, k);
  // It opens with a snap, a little too wide, then breathes.
  float open = smoothstep(0.0, 0.05, k) * (1.0 + 0.22 * exp(-k * 26.0) * sin(k * 60.0));
  float R = mix(1.1, 0.8, fall) * open * (1.0 + 0.025 * sin(vAge * 5.0 + vSeed * 9.0));
  vec2 sway = vec2(sin(vAge * 2.2 + vSeed * 40.0), 0.6 * cos(vAge * 1.7 + vSeed * 23.0));
  vec2 q = p - sway * 0.3 * (1.0 - fall) - down * vec2(0.75, 0.3);
  q *= vec2(1.0 + down * 0.1, 1.0 + down * 0.7);
  float r = length(q);
  float a = atan(q.y, q.x) / 6.28318;
  float turn = a * 8.0 + sway.x * 0.3 + 8.0;
  // Its rim, drawn in between two ribs.
  float rib = abs(fract(turn) - 0.5) * 2.0;     // 1 on a rib
  float rim = R * (0.93 + 0.07 * rib);
  if (down > 0.0) rim *= 0.82 + 0.3 * noise(q * 5.0 + vSeed * 30.0);
  float gone = smoothstep(0.9, 1.0, k);
  if (gone > d) return vec4(0.0);

  if (r < rim) {
    if (r > rim - px * 1.05) return solid(vTint * 0.3, 1.0);
    vec3 c = mod(floor(turn), 2.0) < 0.5 ? vTint : vec3(0.98, 0.95, 0.88);
    // A globe lit from the upper left, with a glint where it is highest.
    vec2 s = q / R;
    float lit = dot(vec3(s, sqrt(max(0.0, 1.0 - dot(s, s)))), vec3(-0.48, 0.52, 0.7)) + (d - 0.5) * 0.12;
    c *= lit > 0.88 ? 1.22 : lit > 0.62 ? 1.04 : lit > 0.36 ? 0.86 : 0.64;
    if (rib > 0.86 && r > R * 0.2) c *= 0.8;
    if (r < R * 0.14) c = vTint * 0.25;
    if (down > 0.0) c *= noise(q * 7.0 + vSeed * 11.0) > 0.5 ? 1.0 : 0.76;
    return solid(min(c, vec3(1.0)), 1.0);
  }
  if (down > 0.3) {
    if (max(abs(p.x), abs(p.y)) < px * 0.9) {
      return solid(vec3(0.12, 0.09, 0.1), 1.0);
    }
    return vec4(0.0);
  }
  // Its shadow on the ground, coming closer.
  vec2 drop = vec2(0.55, -0.68) * 2.6 * (1.0 - fall);
  if (length(p - drop) < R * 0.9) return solid(vec3(0.04, 0.03, 0.07), 0.3);
  return vec4(0.0);
}

vec3 water(float shade) {
  if (shade > 0.72) return vec3(0.98, 0.99, 1.0);
  if (shade > 0.5) return vec3(0.82, 0.91, 0.97);
  if (shade > 0.3) return vec3(0.6, 0.76, 0.89);
  return vec3(0.38, 0.55, 0.74);
}

// ---- 11: the sea thrown up by what blows under it: fingers of water around
// a heart of fire (vAngle: how much), that climb, hang, and fall back in a
// ring of foam. Over land (vTint.b 0) the same in smoke, lower: what a rocket
// blows out of its pit ----
vec4 column(vec2 p, float d) {
  float t = vAge;
  float pick = floor(vSeed * 97.0);
  float px = uPixel / vSize;
  bool dry = vTint.b < 0.5;
  float up = (dry ? 1.25 : 2.15) * (1.0 - exp(-3.2 * t));
  float fall = max(0.0, t - 0.75);
  float rain = 0.34 * fall * fall;      // how far down it all has come
  vec4 o = vec4(0.0);

  // The ring of foam, its far side behind the tower and its near side before.
  float roll = dry ? 0.22 + 0.95 * (1.0 - exp(-0.8 * t))
                   : 0.3 + 1.35 * (1.0 - exp(-1.05 * max(0.0, t - 0.2)));
  vec3 back = vec3(0.0), front = vec3(0.0);
  vec2 boil = vec2(noise(p * 7.0 + vec2(vSeed * 40.0, -t)),
                   noise(p * 7.0 + vec2(t * 0.7, vSeed * 70.0))) - 0.5;
  vec2 b = p + boil * 0.2;
  for (int i = 0; i < 24; i++) {
    float n = hash(vec2(float(i) + 5.0, pick));
    float a = (float(i) + n * 0.7) * 0.2618;
    float wide = roll * (0.9 + 0.2 * hash(vec2(float(i) + 60.0, pick)));
    vec2 c = vec2(cos(a) * wide, sin(a) * wide * 0.44);
    float r = (dry ? 0.19 + 0.14 * n : 0.1 + 0.11 * n) * min(1.0, t * 3.0);
    if (dry && i % 3 == 0) c *= 0.62; // it fills the ring
    if (sin(a) > 0.0) puff(b, c, r, back); else puff(b, c, r, front);
  }
  float grain = noise(p * 15.0 * max(1.0, vSize / 20.0) + vec2(vSeed * 40.0, -t)) - 0.5;
  float worn = smoothstep(0.35, 0.95, vLife) * 1.4;
  for (int side = 0; side < 2; side++) {
    if (side == 1) {
      // The tower: each finger its own height and its own lean.
      float best = 0.0, high = 0.0, across = 0.0;
      for (int i = 0; i < 9; i++) {
        float f = (float(i) - 4.0) / 4.0;
        float n = hash(vec2(float(i) + 31.0, pick));
        float h = up * (1.0 - 0.5 * f * f) * (0.62 + 0.42 * n) - rain * (0.75 + 0.5 * n);
        if (h <= 0.02 || p.y < -0.04 || p.y > h) continue;
        float at = clamp(p.y / h, 0.0, 1.0);
        float lean = f * (0.2 + 0.36 * p.y * p.y / (1.0 + p.y));
        float w = max(px * 0.8, (0.17 - 0.12 * at) * (1.0 + 0.35 * sin(p.y * 9.0 - t * 7.0 + n * 6.0) * at));
        float m = 1.0 - abs(p.x - lean) / w;
        if (m > best) { best = m; high = at; across = (p.x - lean) / w; }
      }
      // It comes apart into drops from the top, and all over as it falls.
      float streak = noise(vec2(p.x * 24.0 + vSeed * 9.0, (p.y + rain) * 5.0 - t * 2.0));
      float holes = smoothstep(0.35, 1.0, high) * 0.55 + smoothstep(0.7, 2.6, t) * 0.85;
      if (best > 0.0 && streak * 0.8 + best * 0.45 + d * 0.1 > holes) {
        float heart = vAngle * exp(-t * 1.25) * 1.5 - abs(p.x) * 1.4 - p.y * 0.28;
        if (heart + grain * 0.7 > 0.3 + d * 0.12) {
          o = solid(fireStep(clamp(0.72 - heart * 0.62 + grain * 0.3, 0.0, 0.7)), 1.0);
        } else {
          float shade = 0.62 - across * 0.24 + (streak - 0.5) * 0.7 + (d - 0.5) * 0.14 - (1.0 - high) * 0.12;
          // Fire seen through the water.
          vec3 c = dry ? smokeStep(1.0 - shade) : water(shade);
          if (heart > 0.02 + d * 0.2) c *= vec3(1.06, 0.8, 0.52);
          o = solid(c, 0.96);
        }
      }
    }
    vec3 best = side == 0 ? back : front;
    if (best.z > 0.04 && worn < best.z * 0.5 + (grain + 0.5) * 0.7 + d * 0.15) {
      float shade = 0.5 - best.x * 0.25 + best.y * 0.42 + best.z * 0.14 + grain * 0.5 + (d - 0.5) * 0.14;
      // Lit from inside for a moment.
      float warm = vAngle * exp(-t * 1.5) - best.z * 0.25 + grain * 0.3;
      vec3 c = !dry ? water(shade)
             : warm > 0.35 ? fireStep(clamp(0.85 - warm * 0.7, 0.1, 0.7))
             : smokeStep(0.9 - shade);
      o = over(solid(c, 0.94), o);
    }
  }
  return o;
}

// ---- 12: oil on the water, spread along the ship (vAngle: the way it
// pointed): a dark skin with a sheen, tongues of fire wandering over it ----
vec4 slick(vec2 p, float d) {
  float k = vLife;
  float c = cos(vAngle), s = sin(vAngle);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c); // y is up here, down there
  float big = noise(p * 3.1 + vSeed * 40.0);
  float fine = noise(p * 10.0 + vSeed * 17.0);
  float r = length(p * vec2(1.0, 1.65));
  float open = 1.0 - exp(-k * 8.0);
  float R = open * (0.34 + big * 0.85 + fine * 0.16);
  if (r > R) return vec4(0.0);
  float edge = r / max(R, 0.01);
  // Fire comes and goes by patches, fewer and fewer of them.
  float where = noise(p * 3.6 + vec2(vSeed * 9.0, vAge * 0.16));
  float lick = noise(p * 15.0 + vec2(vAge * 0.9, vAge * 3.6));
  float fire = where * 1.1 + edge * 0.16 - 0.7 - k * 0.4 + (lick - 0.5) * 0.42;
  if (fire > 0.05 + d * 0.06) {
    return solid(fireStep(clamp(0.74 - fire * 1.5, 0.05, 0.8)), 1.0);
  }
  if (fire > -0.08) return solid(vec3(0.42, 0.17, 0.12), 0.55); // its glow
  if (smoothstep(0.55, 1.0, k) > fine * 0.6 + d * 0.45) return vec4(0.0);
  float sheen = fract(big * 4.0 + fine * 0.4);
  if (sheen < 0.06) return solid(vec3(0.42, 0.36, 0.5), 0.5);
  return solid(vec3(0.07, 0.07, 0.13), edge > 0.86 ? 0.22 : 0.42);
}

// ---- 14: something heavy and cold hits the ground: earth thrown up in a
// crown, dust running off, a crater; no fire ----
vec4 earth(vec2 p, float d) {
  float t = vAge;
  float px = uPixel / vSize;
  float big = noise(p * 4.0 + vSeed * 40.0);
  float fine = noise(p * 11.0 + vSeed * 23.0);
  float grain = noise(p * 7.0 + vec2(vSeed * 60.0, -t * 0.7)) - 0.5;
  vec4 o = vec4(0.0);

  // The crater, and the earth spat out round it.
  vec2 g = p * vec2(1.0, 1.5);
  float r = length(g);
  float open = 1.0 - exp(-t * 14.0);
  float left = 1.0 - smoothstep(0.7, 1.0, vLife);
  float hole = 0.31 * open * (0.82 + big * 0.4);
  float ray = noise(vec2(atan(g.y, g.x) * 3.5 + vSeed * 30.0, 2.0));
  if (left > d) {
    float up = dot(g / max(r, 0.01), vec2(-0.6, 0.8)); // toward the sun
    if (r < hole) {
      o = solid(earthStep(r < hole * 0.55 ? 0.95 : up > 0.1 ? 0.75 : 0.5), 0.95);
    } else if (r < hole * 1.35 + px * 0.5 && fine > 0.25) {
      o = solid(earthStep(up > 0.1 ? 0.25 : 0.65), 0.9);
    } else if (r < hole + ray * ray * 1.3 * open && fine > 0.42 + (r - hole) * 0.5) {
      o = solid(earthStep(0.7), 0.5);
    }
  }

  // Dust running along the ground.
  float run = 1.32 * (1.0 - exp(-2.4 * t));
  float behind = run - length(p * vec2(1.0, 1.3));
  float worn = smoothstep(0.3, 2.7, t);
  float roll = noise(vec2(atan(p.y, p.x) * 5.0, (behind - t * 0.3) * 5.0 + vSeed * 20.0));
  if (uDetail > 0.5 && behind > 0.0 && behind < 0.75 &&
      roll * 0.8 + fine * 0.35 + (d - 0.5) * 0.12 > 0.4 + behind * 0.55 + worn * 0.65) {
    o = over(solid(earthStep(fine > 0.55 ? 0.1 : 0.3), 0.75), o);
  }

  // The crown: jets of earth going up, spreading, falling back as dust.
  vec3 best = vec3(0.0);
  for (int i = 0; i < 9; i++) {
    float f = (float(i) - 4.0) / 4.0;
    float n = hash(vec2(float(i) + 5.0, floor(vSeed * 97.0)));
    float k = t / (1.25 + n * 0.35 - abs(f) * 0.25);
    if (k >= 1.0) continue;
    float top = (1.55 - abs(f) * 0.75 + n * 0.35) * (1.0 - (1.0 - 2.0 * min(k, 0.5)) * (1.0 - 2.0 * min(k, 0.5)));
    top *= 1.0 - 0.55 * max(0.0, k - 0.5) * 2.0;
    for (int j = 0; j < 3; j++) {
      float at = (float(j) + 1.0) / 3.0;
      float y = top * at;
      vec2 c = vec2(f * 0.12 + (f * 0.62 + (n - 0.5) * 0.16) * y, y);
      puff(p + grain * 0.12, c, 0.07 + 0.11 * at * (0.6 + k) + 0.05 * k, best);
    }
  }
  // Its foot.
  puff(p + grain * 0.1, vec2(0.0, 0.06), 0.3 * open * (1.0 - smoothstep(0.5, 1.6, t) * 0.5), best);
  float gone = smoothstep(0.35, 1.7, t) * 1.35;
  if (best.z > 0.04 && gone < best.z * 0.5 + (grain + 0.5) * 0.75 + d * 0.15) {
    float shade = 0.5 - best.x * 0.24 + best.y * 0.36 + best.z * 0.12 + grain * 0.7
                + (d - 0.5) * 0.14 + gone * 0.2;
    o = over(solid(earthStep(clamp(1.0 - shade, 0.0, 0.99)), 0.96), o);
  }
  // Metal on stone: one hard blink, no fire.
  if (t < 0.07 && (min(abs(p.x), abs(p.y)) < px * 0.8 + 0.05 * (1.0 - length(p)) && length(p) < 0.8 || length(p) < 0.2)) {
    o = solid(CREAM, 1.0);
  }
  return o;
}

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0));
}

// ---- 15: lightning over the ground from one point: branches drawn anew
// several times, a ring, a light that stutters ----
vec4 arc(vec2 p, float d) {
  float k = vLife;
  vec2 g = p * vec2(1.0, 1.35);
  float r = length(g);
  float px = uPixel / vSize;
  float beat = floor(vAge / 0.055);
  float roll = hash(vec2(beat, floor(vSeed * 97.0)));
  float on = beat < 1.5 ? 1.0 : step(k * 0.8, roll); // it stutters
  float left = 1.0 - smoothstep(0.35, 1.0, k);
  vec4 o = light(vec3(0.35, 0.68, 1.0), on * left * smoothstep(1.15, 0.1, r) * 0.45, d);
  float ring = 1.08 * (1.0 - exp(-9.0 * vAge));
  if (abs(r - ring) < px * 0.6 && left > d * 0.9) o = over(solid(vec3(0.82, 0.96, 1.0), 0.95), o);
  if (on < 0.5) return o;
  float near = 9.0;
  for (int i = 0; i < 6; i++) {
    vec2 key = vec2(float(i) * 3.1 + beat * 7.0, vSeed * 50.0);
    float n = hash(key);
    if (n > left * 1.2) continue;
    float way = (float(i) + n * 0.7) * 1.0472;
    vec2 from = vec2(0.0);
    for (int j = 0; j < 5; j++) {
      if (float(j) > vAge * 70.0) break; // it runs outward
      float turn = way + (hash(key + float(j) * 1.7) - 0.5) * 1.7;
      vec2 to = from + vec2(cos(turn), sin(turn)) * (0.26 + 0.12 * n);
      near = min(near, segment(g, from, to));
      // A twig.
      if (j == 2) near = min(near, segment(g, from, from + vec2(cos(turn + 1.5), sin(turn + 1.5)) * 0.3) + px * 0.2);
      from = to;
    }
  }
  if (near < px * 0.5) o = solid(vec3(1.0), 1.0);
  else if (near < px * 1.25) o = over(solid(vec3(0.42, 0.74, 1.0), 0.85), o);
  if (r < 0.1 * left + px * 0.6) o = solid(vec3(1.0), 1.0);
  return o;
}

void main() {
  ivec2 cell = ivec2(floor(vWorld / uPixel));
  vec2 w = (vec2(cell) + 0.5) * uPixel;
  vec2 p = (w - vCenter) / vSize;
  p.y = -p.y; // up
  float d = bayer(cell);
  vec4 c;
  if (vKind < 0.5) c = ground(p, d);
  else if (vKind < 1.5) c = cloud(p, d);
  else if (vKind < 2.5) c = burst(p, d);
  else if (vKind < 3.5) c = splash(p, d);
  else if (vKind < 4.5) c = whirl(p, d);
  else if (vKind < 5.5) c = nova(p, d);
  else if (vKind < 6.5) c = dome(p, d);
  else if (vKind < 7.5) c = lance(p, d);
  else if (vKind < 8.5) c = molten(w, p, d);
  else if (vKind < 9.5) c = omen(p, d);
  else if (vKind < 10.5) c = canopy(p, d);
  else if (vKind < 11.5) c = column(p, d);
  else if (vKind < 12.5) c = slick(p, d);
  else if (vKind < 13.5) c = beacon(p, d);
  else if (vKind < 14.5) c = earth(p, d);
  else c = arc(p, d);
  if (c.a <= 0.0 && max(c.r, max(c.g, c.b)) <= 0.0) discard;
  fragColor = c;
}
