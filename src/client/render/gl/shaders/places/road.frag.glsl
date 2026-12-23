#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

uniform usampler2D uTiles;
uniform sampler2D uPaints;    // materials across, styles down
uniform highp sampler2D uQueues;  // the cars that may wait, a road a row (Drivers.ts)
uniform int uPart;
uniform float uZoom;
uniform float uGame;          // seconds of the game: the cars stop with it

in vec2 vAt;
flat in vec4 vEnds;
flat in float vAlong;
flat in int vKind;
flat in int vGrade;
flat in float vWide;
flat in ivec2 vPaint;
flat in float vLeft;
flat in float vBusy;
flat in float vSeed;
flat in int vQueue;
flat in float vOpen;
flat in float vDay;
out vec4 fragColor;

uniform bool uCovered;        // a flood or a fire somewhere

#include_laid

// Whether the road is under water there, or in flames.
bool shut(vec2 at) {
  float age;
  bool going;
  if (kindAt(ivec2(floor(at * 0.5)), age, going) == FIRE) return !going && age < 15.0;
  return overLand(at) > 0.0;
}

// 0..1, the same for the same quarter of a pixel. In whole numbers: there are
// dozens of these to a pixel, and a sine is slow without a graphics card.
float dice(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p * 4.0)) + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}
vec3 paint(int m) {
  return texelFetch(uPaints, ivec2(m, vPaint.y), 0).rgb;
}
vec3 byNight(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
  return mix(clamp(moon, 0.0, 1.0), c, vDay);
}

// The road itself, `side` pixels off its middle, `s` along it.
vec4 surface(float side, float s, float blur) {
  float d = abs(side);
  float half_ = vWide * 0.5;
  float in_ = blur > 0.8 ? clamp((half_ - d) / blur + 0.5, 0.0, 1.0) : step(d, half_);
  if (in_ <= 0.0) return vec4(0.0);
  vec3 c = paint(vPaint.x);
  bool tar = vPaint.x == M_ASPHALT;
  if (vGrade == 0) {
    // Two ruts, here and there overgrown.
    if (blur > 0.8) return vec4(c * 0.92, in_ * 0.5);
    bool worn = dice(floor(vec2(s * 0.25, side + 9.0)) + vSeed) > 0.16;
    return vec4(c * 0.88, d < 0.5 ? 0.22 : worn ? 0.8 : 0.3);
  }
  if (vGrade == 1) {
    c *= 0.95 + 0.05 * dice(floor(vec2(s, side + 9.0)));
    if (!tar) return vec4(c * (d > 1.0 ? 0.88 : 1.0), in_ * 0.88);
    bool dash = d < 0.5 && mod(s, 7.0) < 3.5;
    // From afar the road counts, not the line on it.
    if (dash) c = mix(c, paint(M_LINE), 0.75 * (1.0 - smoothstep(0.4, 1.1, blur)));
    return vec4(c * (d > 1.0 ? 0.92 : 1.0), in_ * 0.94);
  }
  // Two halves, a green strip between them, a white line along the edge.
  if (blur < 1.6) {
    if (d < 0.6) c = paint(M_VERGE);
    else if (d > half_ - 1.0) c = mix(c, paint(M_LINE), 0.42);
  }
  return vec4(c, in_ * 0.96);
}

// A small vehicle and, by night, the light it throws ahead. `off`: pixels
// from the middle of its lane, `ahead`: from its front, `kind`: which one.
vec4 car(float off, float ahead, float kind) {
  float size = kind < 0.16 && vGrade > 0 ? 6.0 : 3.0;
  if (abs(off) < 0.95 && ahead <= 0.0 && ahead > -size) {
    vec3 c = kind < 0.16 ? vec3(0.92, 0.9, 0.86)
           : kind < 0.4 ? vec3(0.97, 0.96, 0.93)
           : kind < 0.55 ? vec3(0.83, 0.2, 0.2)
           : kind < 0.7 ? vec3(0.24, 0.42, 0.72)
           : kind < 0.82 ? vec3(0.96, 0.76, 0.24)
           : vec3(0.24, 0.23, 0.3);
    // The cab of a lorry, the windscreen of a car.
    if (size > 5.0 && ahead > -1.6) c = vec3(0.72, 0.24, 0.2);
    else if (size < 5.0 && ahead < -0.9 && ahead > -2.0) c *= 0.72;
    c = byNight(c);
    if (vDay < 0.5 && ahead < 1.0 - size) c = vec3(1.0, 0.25, 0.2);
    return vec4(c, 1.0);
  }
  if (vDay < 0.5 && ahead > 0.0 && ahead < 8.0) {
    float wide = 0.7 + ahead * 0.22;
    float a = (1.0 - ahead / 8.0) * smoothstep(wide + 0.5, wide - 0.5, abs(off));
    return vec4(1.0, 0.9, 0.62, a * 0.7 * (1.0 - vDay * 2.0));
  }
  return vec4(0.0);
}

// Cars that may wait before a level crossing: Drivers.ts says where each is.
vec4 queued(float off, float along, int side) {
  float at = along - texelFetch(uQueues, ivec2(side, vQueue), 0).r;
  int cell = int(floor(at / float(CAR_CELL)));
  vec4 lit = vec4(0.0);
  // Its front is ahead of all of it, and behind its light.
  for (int k = 1; k >= (vDay < 0.5 ? -2 : 0); k--) {
    int i = cell + k + LEAD_IN;
    if (i < 1 || i >= CAR_CELLS) continue;
    float is_ = texelFetch(uQueues, ivec2(side + i, vQueue), 0).r - 1.0;
    if (is_ < 0.0) continue;
    float front = float((cell + k) * CAR_CELL) + mod(is_, 8.0);
    vec4 c = car(off, at - front, floor(is_ / 8.0) / 1000.0);
    if (c.a == 1.0) return c;
    if (c.a > lit.a) lit = c;
  }
  return lit;
}

vec4 cars(float side, float s) {
  if (vGrade == 0 && vBusy < 2.0) return vec4(0.0);
  float lane = vGrade == 2 ? 2.0 : vGrade == 1 ? 0.8 : 0.0;
  // Which way people go on this side of the road.
  float way = (side > 0.0) != (vLeft > 0.5) ? 1.0 : -1.0;
  float off = abs(side) - lane;
  if (vQueue > 0) return queued(off, s * way, way > 0.0 ? 0 : CAR_CELLS);
  float speed = vGrade == 2 ? 15.0 : vGrade == 1 ? 9.0 : 4.0;
  float gap = vGrade == 2 ? 30.0 : 44.0;
  float at = s * way - uGame * speed + vSeed;
  float n = floor(at / gap);
  float h = dice(vec2(n, vSeed + way * 3.0));
  float full = vGrade == 2 ? 0.3 + 0.05 * vBusy : 0.16 + 0.07 * vBusy;
  if (h > full) return vec4(0.0);
  float front = gap - 9.0 * dice(vec2(n, 5.0)) - 7.0;
  return car(off, at - n * gap - front, dice(vec2(n + 17.0, vSeed)));
}

void main() {
  float blur = max(fwidth(vAt.x), fwidth(vAt.y));
  vec2 px = blur > 0.8 ? vAt : floor(vAt) + 0.5;
  vec2 a = vEnds.xy;
  vec2 ab = vEnds.zw - a;
  float len = max(length(ab), 0.01);
  vec2 u = ab / len;
  vec2 v = vec2(-u.y, u.x);
  float along = dot(px - a, u);
  float side = dot(px - a, v);
  float s = vAlong + along;
  vec4 c = vec4(0.0);

  if (uPart == 3) {
    // It hangs: deepest in its middle.
    float t = clamp((px.x - a.x) / (abs(ab.x) < 0.5 ? 0.5 : ab.x), 0.0, 1.0);
    if (abs(ab.x) < abs(ab.y) * 0.3) t = clamp(along / len, 0.0, 1.0);
    float y = a.y + ab.y * t + vWide * 4.0 * t * (1.0 - t);
    float d = abs(ab.x) < abs(ab.y) * 0.3 ? abs(side) : abs(px.y - y) * max(0.35, abs(u.x));
    float in_ = clamp((0.5 - d) / max(blur, 0.5) + 0.5, 0.0, 1.0);
    c = vec4(byNight(vec3(0.25, 0.2, 0.27)), in_ * 0.6);
  } else if (uPart == 2) {
    if (vKind == 0) {
      uint owner = texelFetch(uTiles, ivec2(floor(px / float(PX))), 0).r & uint(OWNER_MASK);
      if (owner == 0u) discard;
    }
    c = cars(side, s);
    // A bridge stands above it all.
    if (uCovered && vKind == 0 && c.a > 0.0 && shut(px / float(PX))) discard;
  } else if (uPart == 1) {
    float half_ = vWide * 0.5;
    float rail = half_ + 1.0;
    vec3 made = paint(vPaint.x);
    if (abs(side) <= rail && along >= 0.0 && along <= len) {
      c = surface(side, s, blur);
      if (vGrade < 2) c = vec4(made * 0.94, 1.0);
      if (vGrade == 1 && abs(side) < half_) c = vec4(paint(M_ASPHALT), 1.0);
      if (vGrade == 2) c = vec4(mix(paint(M_ASPHALT), c.rgb, 0.9), 1.0);
      if (abs(side) > half_) c = vec4(made * (side * u.x > 0.0 ? 0.92 : 1.12), 1.0);
      c.rgb = byNight(c.rgb);
    } else {
      // Its side under the deck, with what carries it, then its shadow.
      for (int k = 1; k <= 5; k++) {
        vec2 q = px - vec2(0.0, float(k)) - a;
        float qa = dot(q, u);
        if (abs(dot(q, v)) > rail || qa < 0.0 || qa > len) continue;
        bool pier = mod(qa + 2.0, 9.0) < 2.5;
        if (k <= 2 || pier) c = vec4(byNight(made * (k == 1 ? 0.8 : 0.62)), 1.0);
        break;
      }
      if (c.a == 0.0) {
        vec2 q = px - vec2(3.0, 7.0) - a;
        float qa = dot(q, u);
        if (abs(dot(q, v)) <= half_ && qa > 3.0 && qa < len - 3.0) c = vec4(0.06, 0.1, 0.22, 0.26);
      }
    }
  } else {
    uint owner = texelFetch(uTiles, ivec2(floor(px / float(PX))), 0).r & uint(OWNER_MASK);
    if (owner == 0u) discard;
    c = surface(side, s, blur);
  }
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb, c.a * vOpen);
}
