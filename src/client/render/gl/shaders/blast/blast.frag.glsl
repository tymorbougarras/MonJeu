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

// ---- 4: a ship going down, broken in two ----
vec4 wreck(vec2 p, float d) {
  float k = vLife;
  float ca = cos(vAngle), sa = sin(vAngle);
  vec2 q = vec2(p.x, -p.y);
  q = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca); // along the hull
  vec4 o = vec4(0.0);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? 1.0 : -1.0;
    float turn = s * k * 0.75;
    vec2 h = q - vec2(s * (0.36 + k * 0.3), 0.0);
    h = vec2(h.x * cos(turn) + h.y * sin(turn), -h.x * sin(turn) + h.y * cos(turn));
    float len = 0.36 * (1.0 - k * 0.55);  // it slides under from the break
    float bow = clamp((h.x * s + len) / (2.0 * len), 0.0, 1.0);
    float wide = 0.17 * (1.0 - pow(bow, 4.0) * 0.8);
    float side = abs(h.y) / wide;
    if (abs(h.x) < len && side < 1.0) {
      vec3 hull = mix(vTint * 0.8, vec3(0.16, 0.22, 0.32), smoothstep(0.2, 1.0, k));
      if (side > 0.62) hull *= 0.6;
      if (bow < 0.22 && k < 0.7) hull = fireStep(0.15 + k * 0.8 + (d - 0.5) * 0.3);
      if (smoothstep(0.45, 1.0, k) * 1.1 < d) o = solid(hull, 1.0);
    } else if (abs(h.x) < len + 0.09 && side < 1.7 && k < 0.85 && d > 0.25 + k * 0.6) {
      o = over(o, solid(vec3(0.92, 0.97, 1.0), 0.65)); // foam around it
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
    if (r < front && r > front - 0.16 * (1.0 - k)) o = over(light(WARM, 0.8, d), o);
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
    o += light(WARM, near * 0.55 * smoothstep(0.5, 0.0, r), d);
    // Its shaft, thin, lost in the sky.
    float shaft = max(px * 0.6, 0.012 + 0.016 * near);
    float far = smoothstep(2.6, 0.1, p.y);
    if (p.y > 0.0) {
      if (q.x < shaft * far) o += light(CREAM, near * 0.95 * far, d);
      else if (q.x < shaft * 3.2) o += light(WARM, near * 0.45 * far * (1.0 - q.x / (shaft * 3.2)), d);
    }
  }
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
  else if (vKind < 4.5) c = wreck(p, d);
  else if (vKind < 5.5) c = nova(p, d);
  else if (vKind < 6.5) c = dome(p, d);
  else if (vKind < 7.5) c = lance(p, d);
  else if (vKind < 8.5) c = molten(w, p, d);
  else c = omen(p, d);
  if (c.a <= 0.0 && max(c.r, max(c.g, c.b)) <= 0.0) discard;
  fragColor = c;
}
