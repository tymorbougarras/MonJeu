#version 300 es
precision highp float;

uniform sampler2D uPaints;    // materials across, styles down
uniform float uAlpha;
uniform float uGame;          // seconds of the game

in vec2 vAt;
flat in vec2 vSpot;
flat in vec2 vRoad;
flat in vec2 vTracks;
flat in float vHalf;
flat in int vPart;
flat in ivec2 vPaint;
flat in float vLow;
flat in float vLit;
flat in float vSide;
flat in float vDay;
out vec4 fragColor;

vec3 paint(int m) {
  return texelFetch(uPaints, ivec2(m, vPaint.y), 0).rgb;
}
vec3 byNight(vec3 c) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 moon = mix(vec3(l), c, 1.3) * vec3(0.52, 0.5, 0.55) + vec3(0.025, 0.025, 0.04);
  return mix(clamp(moon, 0.0, 1.0), c, vDay);
}
float dice(float a, float b) {
  uint h = uint(int(a) + 4096) * 0x9E3779B1u + uint(int(b) + 4096) * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

// What people drive on, level with the rails: slabs on a real road, planks on
// a track. The rails come over it.
vec4 deck(vec2 p) {
  vec2 px = floor(p) + 0.5 - vSpot;
  float d = dot(px, vec2(-vRoad.y, vRoad.x));
  if (abs(d) > vHalf + 0.2) return vec4(0.0);
  // Twelfths of a tile, as the rails are.
  vec2 q = (p - vSpot) * 2.0;
  vec2 side = vec2(-vTracks.y, vTracks.x);
  if (dot(side, vec2(0.6, 0.8)) < 0.0) side = -side;
  float o = floor(dot(q, side)) + 0.5;
  float r = floor(dot(q, vTracks)) + 0.5;
  if (abs(o) > float(BED)) return vec4(0.0);
  bool made = vPaint.x == M_ASPHALT;
  vec3 c = paint(vPaint.x);
  if (made) {
    // Slabs between the rails, and one on either side of them.
    float off = abs(abs(o) - 5.5);
    if (off < 5.0) {
      c = vec3(0.55, 0.53, 0.53) * (0.95 + 0.08 * dice(floor(r / 8.0), o > 0.0 ? 1.0 : 2.0));
      if (mod(r, 8.0) < 1.0) c *= 0.8;
    } else {
      c *= 0.94;
    }
  } else {
    float plank = floor((o + 24.0) / 3.0);
    c = vec3(0.56, 0.41, 0.28) * (0.88 + 0.24 * dice(plank, floor((r + plank * 5.0) / 14.0)));
    if (mod(o + 24.0, 3.0) < 1.0) c *= 0.78;
  }
  // The white line along a highway goes on.
  if (made && vHalf > 3.0 && abs(d) > vHalf - 1.0) c = mix(c, paint(M_LINE), 0.42);
  // The side the light doesn't reach.
  if (abs(d) > vHalf - 0.8 && d * dot(vec2(-vRoad.y, vRoad.x), vec2(0.6, 0.8)) > 0.0) c *= 0.82;
  return vec4(byNight(c), 1.0);
}

// Where those stop who come up to it: their half of the road only.
vec4 line(vec2 p) {
  vec2 px = floor(p) + 0.5 - vSpot;
  float d = dot(px, vec2(-vRoad.y, vRoad.x)) * vSide;
  float s = dot(px, vRoad);
  if (abs(s) > 0.5 || d < 0.4 || d > vHalf - 0.4) return vec4(0.0);
  return vec4(byNight(paint(M_LINE)), 0.8);
}

const vec3 INK = vec3(0.16, 0.12, 0.16);
const vec3 RED = vec3(0.86, 0.17, 0.16);
const vec3 WHITE = vec3(0.98, 0.96, 0.93);
const vec3 SHADE = vec3(0.06, 0.08, 0.2);

// Where p is on the way from a, `reach` along `way`: along it, and beside it.
vec2 on(vec2 p, vec2 a, vec2 way) {
  return vec2(dot(p - a, way), dot(p - a, vec2(-way.y, way.x)));
}

// Beside the road the arm on its post, and behind it the lights and the cross
// on theirs, seen as all that stands on the map: from the south, upright.
// Twelfths of a tile.
vec4 gate(vec2 p) {
  vec2 right = vec2(-vRoad.y, vRoad.x) * vSide;
  vec2 foot = floor((vSpot + right * (vHalf + 1.2)) * 2.0);
  vec2 q = floor(p * 2.0) - foot;
  // The arm turns about its end, up to nearly upright.
  float turn = (1.0 - vLow) * 1.4;
  vec2 way = -right * cos(turn) + vec2(0.0, -1.0) * sin(turn);
  // It shuts the side of those who come: those on the tracks can leave.
  float reach = (vHalf + 2.0) * 2.0;
  float seen = max(length(way), 0.01);
  way /= seen;
  // The sign stands a step farther from the road and from the tracks.
  vec2 s = q - floor(right * 5.0 - vRoad * 2.0 + 0.5);
  bool first = fract(uGame * 1.1) < 0.5;
  bool on_ = vLit > 0.5 && vLit < 1.5;
  // Far away: no room for it.
  if (vLit > 1.5) s = vec2(999.0);
  vec4 c = vec4(0.0);

  // On the ground: what they keep the light from.
  float lies = cos(turn);
  if (lies > 0.1) {
    vec2 a = on(q + 0.5, vec2(3.0, 3.5), normalize(-right));
    if (a.x > 0.0 && a.x < reach * lies && abs(a.y) < 1.0) c = vec4(SHADE, 0.26);
  }
  vec2 slant = normalize(vec2(1.0, 0.5));
  vec2 a = on(s + 0.5, vec2(1.0, 0.0), slant);
  if (a.x > 0.0 && a.x < 8.0 && abs(a.y) < 1.0) c = vec4(SHADE, 0.26);

  // The sign: its post, the board with the two lamps, the cross.
  if (s.x == 0.0 && s.y >= -14.0 && s.y <= 0.0) {
    c = vec4(byNight(vec3(0.74, 0.73, 0.77) * (s.y == 0.0 ? 0.6 : 1.0)), 1.0);
  }
  if (abs(s.x) <= 4.0 && s.y >= -10.0 && s.y <= -7.0) c = vec4(byNight(INK), 1.0);
  for (float x = -3.0; x < 3.0; x += 5.0) {
    if (s.x < x || s.x > x + 1.0 || s.y < -9.0 || s.y > -8.0) continue;
    bool lit = on_ && (x < 0.0) == first;
    c = lit ? vec4(s.y < -8.5 ? vec3(1.0, 0.5, 0.4) : vec3(1.0, 0.24, 0.2), 1.0)
            : vec4(byNight(RED * 0.45), 1.0);
  }
  vec2 x = abs(s - vec2(0.0, -14.0));
  if (x.x <= 4.0 && x.y <= 3.0 && abs(x.x - x.y * 1.33) < 0.9) {
    c = vec4(byNight(x.x > 3.0 ? RED : WHITE), 1.0);
  }

  // The arm, striped, with its weight behind the hinge, over its post.
  if (q.x >= -1.0 && q.x <= 1.0 && q.y >= -5.0 && q.y <= 0.0) {
    vec3 is_ = q.x < 0.0 ? vec3(0.78, 0.77, 0.8) : q.x < 1.0 ? vec3(0.62, 0.61, 0.66) : vec3(0.42, 0.4, 0.47);
    c = vec4(byNight(q.y == 0.0 ? is_ * 0.7 : is_), 1.0);
  }
  a = on(q + 0.5, vec2(0.5, -4.5), way);
  if (a.x > -4.0 && a.x < reach * seen && abs(a.y) <= 1.0) {
    vec3 is_ = a.x < -1.0 ? INK * 1.6 : mod(a.x + 1.0, 8.0) < 4.0 ? RED : WHITE;
    // The light is up-left.
    if (a.y * (way.x - way.y) > 0.0) is_ *= 0.84;
    c = vec4(byNight(is_), 1.0);
  }

  // The light that the lamps throw around.
  if (on_) {
    vec2 lamp = vec2(first ? -2.0 : 3.0, -8.0);
    float glow = floor(max(0.0, 1.0 - length(s - lamp) / 9.0) * 4.0) / 4.0;
    float much = glow * mix(0.5, 0.2, vDay);
    if (c.a < 1.0) c = mix(c, vec4(RED, 1.0), much);
    else c.rgb += RED * much * 0.3;
  }
  return c;
}

void main() {
  vec4 c;
  if (vPart == 0) c = deck(vAt);
  else if (vPart == 1) c = line(vAt);
  else {
    // From further away several of its pixels are one of the screen.
    vec2 dx = dFdx(vAt);
    vec2 dy = dFdy(vAt);
    if (abs(dx.x) < 0.45) c = gate(vAt);
    else {
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 9; i++) {
        vec4 one = gate(vAt + dx * (float(i % 3) - 1.0) / 3.0 + dy * (float(i / 3) - 1.0) / 3.0);
        sum += vec4(one.rgb * one.a, one.a);
      }
      c = vec4(sum.rgb / max(sum.a, 0.001), sum.a / 9.0);
    }
  }
  if (c.a <= 0.0) discard;
  fragColor = vec4(c.rgb, c.a * uAlpha);
}
