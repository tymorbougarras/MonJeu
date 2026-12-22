#version 300 es
precision highp float;

// What falls from it, in the map's own pixels: drops that end in a small
// splash, or flakes that take their time. The land shows between them.

#include_cloud

uniform float uTime;   // seconds
uniform float uQuiet;  // how much of it shows, less from afar

out vec4 fragColor;

float hash(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

void flakes(ivec2 q, float thick) {
  // One flake to a cell, a new one each time it is down.
  const ivec2 SIZE = ivec2(8, 10);
  float t = floor(uTime * 8.0) / 8.0;
  ivec2 cell = ivec2(floor(vec2(q) / vec2(SIZE)));
  float h = hash(cell);
  float life = t * (0.24 + 0.12 * h) + h * 17.0;
  int turn = int(floor(life));
  life -= float(turn);
  float here = hash(cell * 3 + ivec2(turn * 7, turn * 13));
  if (here > thick * 1.25) discard;
  float side = hash(cell * 5 + ivec2(turn, 91));
  float sway = sin(life * 9.0 + h * 6.28) * 1.3;
  ivec2 at = ivec2(floor(vec2(1.5 + side * 5.0 + sway * 0.7 + life * 1.4, life * 9.0)));
  ivec2 d = q - cell * SIZE - at;
  // One pixel, now and then two: a cross would be a star.
  bool on = d == ivec2(0) || (h > 0.7 && d == ivec2(1, 0));
  if (!on) discard;
  float fades = min(1.0, min(life, 1.0 - life) * 6.0);
  vec3 c = vec3(0.95, 0.97, 1.0) * mix(0.68, 1.0, vDay);
  fragColor = vec4(c, (d == ivec2(0) ? 0.85 : 0.6) * uQuiet * step(0.34, fades));
}

void drops(ivec2 q, float thick, bool storm) {
  // Leaning with the wind: a pixel aside every third one down.
  int lean = storm ? 2 : 3;
  ivec2 size = storm ? ivec2(4, 15) : ivec2(5, 17);
  float t = floor(uTime * 14.0) / 14.0;
  int across = q.x - int(floor(float(q.y) / float(lean)));
  int lane = int(floor(float(across) / float(size.x)));
  int down = q.y + int(hash(ivec2(lane, 5)) * 64.0);
  ivec2 cell = ivec2(lane, int(floor(float(down) / float(size.y))));
  float h = hash(cell);
  float life = t * (1.25 + 0.5 * h) + h * 23.0;
  int turn = int(floor(life));
  life -= float(turn);
  if (hash(cell * 3 + ivec2(turn * 7, turn * 13)) > thick * 1.2) discard;
  ivec2 in_ = ivec2(across - cell.x * size.x, down - cell.y * size.y);
  int col = 1 + int(hash(cell * 5 + ivec2(turn, 91)) * float(size.x - 2));
  int foot = size.y - 3;
  float dim = mix(0.6, 1.0, vDay);
  int head = int(life / 0.6 * float(foot + 1));
  int long_ = storm ? 6 : 5;
  if (life < 0.6) {
    if (in_.x != col || in_.y > min(head, foot) || in_.y <= head - long_) discard;
    fragColor = vec4(vec3(0.74, 0.82, 0.88) * dim, (in_.y == head ? 0.62 : 0.46) * uQuiet);
    return;
  }
  // The splash: a point, then a small crown.
  ivec2 d = in_ - ivec2(col, foot);
  bool on = life < 0.72 ? d == ivec2(0) : life < 0.88 && d.y == -1 && abs(d.x) == 1;
  if (!on) discard;
  fragColor = vec4(vec3(0.90, 0.95, 0.97) * dim, 0.6 * uQuiet);
}

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  float thick = thickAt((vec2(q) + 0.5) * uPixel);
  if (thick <= 0.06) discard;
  // The drops belong to the map, not to the cloud that goes by over them.
  ivec2 on = q + ivec2(floor(vMiddle / uPixel + 0.5));
  int kind = int(vLook.z + 0.5);
  if (kind == SNOW) flakes(on, thick);
  else drops(on, thick * (kind == STORM ? 1.5 : 1.0), kind == STORM);
}
