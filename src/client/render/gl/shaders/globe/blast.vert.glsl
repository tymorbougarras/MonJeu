#version 300 es
precision highp float;

// The map's own explosions (blast.frag.glsl), on the ball: what burns on the
// ground lies on it, what rises stands up from it, past the edge of the world
// if need be.

#include_sheet

layout(location = 0) in vec2 aCorner; // 0..1
layout(location = 1) in vec4 aAt;     // x, y, size (tiles), seed (0..1)
layout(location = 2) in vec4 aWhat;   // kind, birth (s), life (s), angle (rad)
layout(location = 3) in vec4 aTint;   // colour; a: pace

uniform float uNow;
uniform vec2 uMapSize;

out vec2 vWorld;
flat out vec2 vCenter;
flat out float vSize;
flat out float vSeed;
flat out float vKind;
flat out float vAge;
flat out float vLife;
flat out float vAngle;
flat out vec3 vTint;

vec3 reach(float kind) {
  if (kind < 0.5) return vec3(2.25, 2.25, 2.25); // ground
  if (kind < 1.5) return vec3(1.3, 2.75, 0.55);  // cloud
  if (kind < 2.5) return vec3(1.5, 1.7, 1.5);    // burst
  if (kind < 5.5) return vec3(1.15, 1.15, 1.15); // nova
  if (kind < 6.5) return vec3(2.05, 1.3, 1.05);  // dome
  return vec3(1.75, 5.0, 1.2);                   // lance
}

void main() {
  float age = uNow - aWhat.y;
  vLife = age / aWhat.z;
  vAge = age * aTint.a;
  vKind = aWhat.x;
  vAngle = aWhat.w;
  vTint = aTint.rgb;
  vSize = aAt.z;
  vSeed = aAt.w;
  vCenter = aAt.xy;
  vec3 r = reach(vKind) * vSize;
  vec2 off = vec2(mix(-r.x, r.x, aCorner.x), mix(-r.y, r.z, aCorner.y));
  vWorld = aAt.xy + off;
  if (vLife < 0.0 || vLife >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec2 s = (aAt.xy / uMapSize - EDGE) / vec2(1.0 - 2.0 * EDGE, 1.0) + vec2(0.0, EDGE);
  float lon = (s.x - 0.5) * 2.0 * PI;
  float lat = (0.5 - s.y) * PI;
  vec3 C = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  off *= 2.0 * PI / uMapSize.x;
  vec3 p;
  bool lies = vKind < 0.5 || (vKind > 4.5 && vKind < 5.5);
  if (lies) {
    vec3 E = vec3(cos(lon), 0.0, -sin(lon));
    vec3 N = vec3(-sin(lat) * sin(lon), cos(lat), -sin(lat) * cos(lon));
    p = turned(C * 1.014 + E * off.x - N * off.y);
  } else {
    // Seen from right above, it leans back so that its shape still shows.
    vec3 n = turned(C);
    vec3 up = normalize(vec3(n.xy, n.z * 0.35) + vec3(0.0, 0.95 * max(0.0, n.z), 0.0));
    vec3 side = normalize(vec3(up.y, -up.x, 0.0) + vec3(1e-4, 0.0, 0.0));
    p = n * 1.012 + vec3(0.0, 0.0, 0.02) + side * off.x - up * off.y;
  }
  gl_Position = project(p);
}
