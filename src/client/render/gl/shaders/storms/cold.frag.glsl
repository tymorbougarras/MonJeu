#version 300 es
precision highp float;
precision highp int;

// A cold wave: nothing but wind, that one sees by the snow it drives.

#include_storm

out vec4 fragColor;

const vec3 WHITE = vec3(0.97, 0.985, 1.0);
const vec3 PALE = vec3(0.86, 0.895, 0.94);
const vec3 COLD = vec3(0.69, 0.75, 0.83);

// A sine near enough, `t` in turns: small PCs are slow at true ones.
float wave(float t) {
  t = fract(t) * 2.0 - 1.0;
  return t - t * abs(t);
}

void main() {
  // Nothing here: the way out that small PCs take at once, unlike `discard`.
  fragColor = vec4(0.0);
  vec2 q = floor(vAt / uPixel);
  vec2 at = (q + 0.5) * uPixel;
  // How far out, 0 in the middle, 1 at the edge, squared.
  float out_ = dot(at, at) / (uRadius * uRadius);
  if (out_ > 1.18) return;

  // The wind's own axes, laid on the map.
  vec2 map = at + uMiddle;
  vec2 side = vec2(-uWay.y, uWay.x);
  float along = dot(map, uWay);
  float across = dot(map, side);

  float zone = min(2.9 - 2.5 * out_, 1.0) * uStrength;
  float dither = sieve(ivec2(q + floor(uMiddle / uPixel + 0.5)));

  // From afar no line at all, they would be taken for scratches: a pale veil
  // drawn out by the wind, that lets nearly all of the land through.
  if (uPixel > 1.5) {
    vec2 drift = vec2((along - uTime * 9.0) / 230.0, across / 90.0) + uSeed;
    float veil = (textureLod(uNoise, drift, 0.0).r - 0.42) * 3.6 * zone;
    veil = floor(clamp(veil, 0.0, 1.0) * 2.0 + dither) * 0.5;
    fragColor = vec4(lit(PALE), veil * 0.26);
    return;
  }

  // Whirls: here and there it turns on itself, all it carries with it.
  const float ROOM = 50.0;
  vec2 room = vec2(along - uTime * 8.0, across) * (1.0 / ROOM);
  room.x += floor(room.y) * 0.37;
  vec2 cell = floor(room);
  float w = fract(dot(cell, vec2(0.7549, 0.5698)) + uSeed * 5.0);
  vec2 off = room - cell - 0.3 - 0.4 * fract(w * vec2(331.0, 1777.0));
  float eddy = w < 0.3 ? max(0.0, 1.0 - dot(off, off) * 11.1) : 0.0;
  float t = eddy * (w < 0.15 ? 2.6 : -2.6);
  float s = 2.0 * ROOM * t / (1.0 + t * t);
  // By this tangent: nothing outside of them, near half a turn in the middle.
  along -= s * (off.y + off.x * t);
  across += s * (off.x - off.y * t);

  // The bends of the wind, that go with it, and its gusts, that run ahead.
  float air = along - uTime * 8.0;
  float slow = wave(air * 0.0075 + across * 0.0033 + uSeed);
  float quick = wave(across * 0.006 - air * 0.016 + slow * 1.6 + uSeed * 7.0);
  float b = across + slow * 32.0 + quick * 17.0;
  float gust = abs(fract((air - uTime * 7.0) * 0.0088 + slow * 1.2) - 0.5);

  // Each lane of it carries snakes of snow, or dashes that race.
  const float BROAD = 5.6;
  float v = b / BROAD;
  float lane = floor(v);
  float h = fract(lane * (1.0 / 61.0));
  h = fract(h * (37.7 + h * 795.2) + uSeed);
  bool fast = h > 0.66;
  float a = fast ? along * 0.037 - uTime * 1.63 : along * 0.01087 - uTime * (0.13 + 0.13 * h);
  a += h * 97.0;
  float link = floor(a);
  float g = fract(h * 7.3 + link * (0.7549 + h));
  float full = zone * (gust * 1.2 + (fast ? 0.0 : 0.44)) + eddy * 0.4 - g;
  if (full <= 0.0) return;

  // Where in it: `u` from tail to head, `away` from its middle.
  float g2 = fract(g * 57.0);
  float g3 = fract(g * 913.0);
  float size = 0.4 + 0.58 * g2;
  if (fast) size *= 0.36;
  float u = (a - link - (1.0 - size) * g3) / size;
  float away = (v - lane - 0.3 - 0.4 * g3) * BROAD;
  // One drawn pixel thick, never more: a road or a border is thicker.
  if (u <= 0.0 || u >= 1.0 || abs(away) >= 0.55 * uPixel) return;

  // Whole at its head, it breaks up and pales towards its tail.
  float grain = textureLod(uNoise, vec2(a * 92.0, b) * vec2(1.0 / 66.0, 1.0 / 16.0), 0.0).b - 0.5;
  float whole = min(min(u * 1.5, (1.0 - u) * 6.0), min(full * 5.0, 1.0)) + grain * 0.5;
  if (whole < 0.9 * dither) return;
  vec4 c = vec4(COLD, 0.38);
  if (fast || u > 0.72) c = vec4(WHITE, 0.66);
  else if (u > 0.4) c = vec4(PALE, 0.52);
  fragColor = vec4(lit(c.rgb), c.a);
}
