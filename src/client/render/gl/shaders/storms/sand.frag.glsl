#version 300 es
precision highp float;
precision highp int;

// A sandstorm, seen from a little above and from the south: a wall of dust
// whose heads roll over one another, and behind it sand blown along the
// ground, in streamers with the land between them.

#include_storm
#include_ramp

out vec4 fragColor;

// Two of the ramp's shades, spelt out: they are most of what is drawn.
const vec3 GOLD = vec3(0.9255, 0.8471, 0.6902);
const vec3 BROWN = vec3(0.5922, 0.4549, 0.3098);
const vec3 FOLD = vec3(0.5320, 0.4030, 0.2840);  // a little below it

const float APART = 8.5;  // from one column of heads to the next, tiles
const float DEEP = 6.5;   // half the wall, back to front
const float RISE = 4.0;   // how far up the picture its height goes
const float ROLL = 0.42;  // heads that reach the ground, in each column a second
const float HEADS = 3.0;  // in a column at one time

// The wall's five shades, from its lit heads to its folds.
vec3 dust(float t) {
  return t < 0.4 ? 0.5 * (earthStep(t) + earthStep(t + 0.1)) : FOLD;
}

// A wave like a sine, `x` in turns.
float wave(float x) {
  float t = fract(x) * 2.0 - 1.0;
  return 4.0 * t * (1.0 - abs(t));
}

// The stuff of storm.glsl, unsmoothed: half the price, and as crisp as the rest.
vec4 crumbs(vec2 at, float size) {
  vec2 p = (at / size + uSeed * vec2(3.7, 9.1)) * float(NOISE);
  return texelFetch(uNoise, ivec2(floor(p)) & (NOISE - 1), 0);
}

// How far ahead of the storm's middle the wall stands, `c` tiles aside: a bow,
// not the same on both sides, that sways.
float bow(float c) {
  float k = c / uRadius + (uSeed - 0.5) * 0.24;
  return uRadius * (0.8 - 0.44 * k * k);
}
float frontAt(float c) {
  return bow(c) + 5.0 * wave(c * 0.0151 + uSeed * 7.0 + uTime * 0.008);
}

// The nearest head of dust: its slope toward the eye, and how far it has
// rolled, -1 behind the crest to 1 on the ground. None: -2.
vec4 headAt(vec2 at, float f, float c, vec2 side, float lump) {
  vec4 head = vec4(0.0, 0.0, 0.0, -2.0);
  float best = -1e6;
  float next = -1e6;
  float x = (c + uWay.x * RISE * 0.7) / APART - 0.5 + (lump - 0.4) * 0.6;
  float first = floor(x);
  int own = int(uSeed * 997.0);
  float thick = (7.6 + uPixel) * mix(0.5, 1.0, uStrength) * (0.72 + 0.66 * lump);
  for (int i = 0; i < 2; i++) {
    float j = first + float(i);
    float h = hash(ivec2(int(j), own));
    float cj = (j + 0.5 + (h - 0.5) * 0.25) * APART;
    float k = abs(cj) / uRadius;
    float tall = fract(h * 5.3);
    float wide = thick * (0.85 + 0.4 * tall - 0.7 * k * k * k * k);
    tall = RISE * (0.6 + tall);
    float up = uWay.y * tall;
    float fj = frontAt(cj) + (h - 0.5) * 4.0;
    float yj = f - fj + up;
    if (abs((x - j) * APART) < wide + 2.0 && abs(yj) < DEEP + 4.0) {
      float gone = 1.0 - 1.25 * uStrength + max(0.0, k - 0.7) * 2.0;
      // Where this column would have a head right here.
      float v = 2.0 * yj / (DEEP + sqrt(max(DEEP * DEEP + 4.0 * up * yj, 0.0)));
      float run = uTime * ROLL + h * 7.0;
      float m = floor((v + 1.0) * 0.5 * HEADS - run - 0.5);
      for (int e = 0; e < 2; e++) {
        float hm = fract(h * 13.0 + m * 0.618);
        v = (m + 0.35 + hm * 0.3 + run) * (2.0 / HEADS) - 1.0;
        float v2 = min(v * v, 1.0);
        float ahead = fj + DEEP * v;
        float aside = (hm - 0.5) * 4.0;
        // No wider than the two columns looked at allow.
        float big = min(wide * (0.66 + 0.28 * hm), 6.0 + uPixel + 3.0 * lump - abs(aside));
        big *= (1.0 - v2 * v2) * clamp((hm - gone) * 5.0, 0.0, 1.0);
        vec2 off = at - uWay * ahead - side * (cj + aside) + vec2(0.0, tall * (1.0 - v2));
        float o = big * big - dot(off, off);
        if (o > 0.0) {
          o = sqrt(o);
          // The one that is higher, or more to the south, hides the other.
          float near = 6.0 * (1.0 - v2) + 0.5 * (uWay.y * ahead + side.y * cj) + o;
          next = max(next, min(near, best));
          if (near > best) {
            best = near;
            head = vec4(off / big, o / big, v);
          }
        }
        m += 1.0;
      }
    }
  }
  // The fold between two of them.
  head.z -= clamp(1.0 - (best - next) * 0.45, 0.0, 1.0);
  return head;
}

// Loose sand caught in a small whirl, here and there along the storm's flanks.
// `along`: tiles, with the wind; `off`: from the middle of that flank.
vec2 whirl(float along, float off, float flank, float thick) {
  float cell = floor(along / 38.0);
  float h = fract(cell * 0.618 + flank * 0.37 + uSeed * 5.0);
  vec2 o = vec2(along - (cell + 0.2 + h) * 38.0, off + (h - 0.3) * 18.0);
  float l = dot(o, o) / (16.0 + 48.0 * h);
  float sand = 0.0;
  if (h < 0.6 && l < 1.0) {
    l = sqrt(l);
    float turn = fract(atan(o.y, o.x + 0.001) * 0.3183 + l * 1.5 - uTime * 1.1);
    float arm = (1.0 - abs(turn - 0.5) * (2.6 + 3.0 * l)) * min(1.0, thick * 1.6);
    sand = arm < 0.25 ? 0.0 : arm > 0.6 ? 0.45 : 0.3;
  }
  return vec2(-1.0, sand);
}

// The sand on the ground: streamers that the wind drives past, `f` tiles with
// it and `c` aside. They belong to the map, not to the storm that goes by.
vec2 streamers(float f, float c, vec2 side, float thick, float veil) {
  float gf = f + dot(uMiddle, uWay);
  // They spread a little toward the wall.
  float gc = c + dot(uMiddle, side) - f * c * 0.0016;
  vec4 s = crumbs(vec2((gf - uTime * 14.0) * 0.17, gc), 40.0);
  float line = 1.0 - abs(s.b - 0.5) * 8.0;
  float v = line - max(0.0, 1.15 - thick * 0.75 - s.r) * 3.0;
  // Grains that hop along with it.
  if (s.a > 1.0 - 0.01 * thick / uPixel) v = 1.0;
  v = max(v, veil + (s.b - 0.5) * 1.6);
  vec2 sand = vec2(-1.0, v < 0.25 ? 0.0 : v > 0.55 ? 0.45 : 0.3);
  float off = abs(c) - uRadius * 0.62;
  if (abs(off) < 12.0) {
    vec2 curl = whirl(gf - uTime * 5.0, off, sign(c), thick);
    if (curl.y > 0.0) sand = curl;
  }
  return sand;
}

// What is there: how dark the wall is, 0..0.6 (-1: loose sand, or shade), and
// how opaque.
vec2 dustAt(ivec2 q, vec2 at) {
  float f = dot(at, uWay);
  vec2 side = vec2(-uWay.y, uWay.x);
  float c = dot(at, side);
  float k = c / uRadius;
  // Tiles ahead of the wall, roughly, before it is worth a closer look.
  float y = f - bow(c);
  float r2 = dot(at, at) / (uRadius * uRadius);
  vec2 o = vec2(-1.0, 0.0);
  if (y < 22.0 && r2 < 1.15) {
    float veil = 0.0;
    if (y > -22.0 && abs(k) < 1.02) {
      float d = sieve(q);
      y = f - frontAt(c);
      // Smoother from afar, or its lumps would be mere noise.
      float grain = 22.0 + 24.0 * uPixel;
      vec2 stuffAt = vec2(c, f - uTime * 1.6 * DEEP * ROLL / HEADS);
      float lump = crumbs(stuffAt, grain).g;
      vec4 head = vec4(-2.0);
      if (abs(y + uWay.y * 2.0) < 11.5) {
        head = headAt(at, f, c, side, lump);
        if (head.w < -1.0 && abs(y + uWay.y * 2.0) < 6.0 &&
            lump * 0.5 + uStrength - max(0.0, abs(k) - 0.7) * 3.0 > 0.6) {
          head = vec4(0.0, 0.0, 0.35, 0.0);
        }
      }
      if (head.w > -1.0) {
        const vec2 SUN = vec2(-1.2, -1.5);
        float sunny = crumbs(stuffAt + vec2(dot(SUN, side), dot(SUN, uWay)), grain).g;
        float s = 0.46 + 0.58 * dot(head.xyz, vec3(-0.55, -0.65, 0.5)) + (lump - sunny) * 1.0;
        // The wall as a whole has its own lit side, and a dim foot.
        s -= head.w * (0.06 + 0.13 * dot(uWay, vec2(0.65, 0.76)));
        // By night its folds would pass for an army.
        float t = clamp(mix(0.56, 0.62, uDay) - s * 0.62 + (d - 0.5) * 0.09, 0.0, 0.59);
        // Crisp in front, it thins toward the back.
        float back = (lump - 0.45) * 1.6 - (y + uWay.y * 2.5) / DEEP + d * 0.25;
        if (back < 1.7) o = vec2(t, back < 1.0 ? 0.75 : back < 1.4 ? 0.55 : 0.35);
      } else {
        // Its shade, on the side away from the sun.
        const vec2 CAST = vec2(5.0, 6.0);
        float dark = 1.0 - abs(y - dot(CAST, uWay)) / 8.5 - max(0.0, abs(k) - 0.8) * 5.0 +
                     (lump - 0.4) * 0.7;
        if (dark * uStrength > d * 0.35) o = vec2(-1.0, 0.22);
        // Dust that licks the ground before it and hangs behind it.
        veil = (lump - 0.1 - max(y - 6.0, -4.0 - y) * 0.055 + d * 0.12) * uStrength;
      }
    }
    float thick = y > 0.0 ? 1.3 - y * 0.07 : 0.9 + y * 0.005;
    thick = min(thick, 3.0 - 2.9 * r2) * uStrength;
    if (o.x < 0.0 && thick > 0.15) {
      vec2 sand = streamers(f, c, side, thick, veil);
      if (sand.y > 0.0) o = sand;
    }
  }
  return o;
}

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 o = dustAt(q, (vec2(q) + 0.5) * uPixel);
  if (o.y > 0.0) {
    vec3 c = o.y < 0.25 ? BROWN : GOLD;
    if (o.x >= 0.0) c = dust(o.x);
    // Sand keeps its colour under the moon.
    fragColor = vec4(lit(c * mix(vec3(1.16, 1.06, 0.84), vec3(1.0), uDay)), o.y);
  } else {
    discard;
  }
}
