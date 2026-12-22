#version 300 es
precision highp float;

// The war seen from space, in square points: missiles on their arcs out of
// the air, the fires of the fronts, and satellites on watch. Every point is
// worked out here from its number, so a flight costs one small instance.

#include_sheet
#include_noise
#include_ramp

layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
layout(location = 2) in vec4 aC;

uniform int uWhat;       // 0 flights, 1 fronts, 2 satellites
uniform int uCount;      // points of one instance
uniform float uTime;
uniform float uPixel;    // canvas px of one drawn pixel
uniform float uShown;
uniform int uStyle;

out vec4 vColor;
flat out float vBig;  // drawn pixels across

const float TAU = 6.2831853;

vec3 around(vec3 a, vec3 b, float f) {
  float o = acos(clamp(dot(a, b), -0.9999, 0.9999));
  return (a * sin((1.0 - f) * o) + b * sin(f * o)) / sin(o);
}

void hide() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vColor = vec4(0.0);
}

// aA: from, how far it is (0..1); aB: to, how high it goes; aC: how much of
// it still shows, its weight (1 an atom bomb), its seed, 1 if shot down.
void flight() {
  float f = float(gl_VertexID) / float(uCount - 2);
  bool head = gl_VertexID == uCount - 1;
  float now = aA.w;
  if (head) f = now;
  float age = now - f;
  if (age < 0.0) { hide(); return; }
  vec3 p = around(aA.xyz, aB.xyz, f) * (1.012 + aB.w * 4.0 * f * (1.0 - f));
  vec3 hot = uStyle == 2 ? vec3(1.0, 0.78, 0.34) : uStyle == 1 ? vec3(0.72, 0.12, 0.08) : vec3(1.0, 0.95, 0.80);
  vec3 tail = uStyle == 2 ? vec3(1.0, 0.50, 0.10) : uStyle == 1 ? vec3(0.45, 0.10, 0.07) : vec3(1.0, 0.45, 0.15);
  float fresh = smoothstep(0.22, 0.0, age);
  float left = uStyle == 1 ? max(0.55, 1.0 - age) : max(0.20, 1.0 - age * 1.4);
  float size = head ? 2.0 + aC.y : age < 0.05 ? 1.5 + aC.y * 0.5 : 1.0;
  // The engine's flame wavers.
  if (head) size += step(0.5, fract(uTime * 9.0 + aC.z));
  gl_Position = project(turned(p));
  vColor = vec4(mix(tail, hot, fresh), left * aC.x);
  // Shot down: a cold flash where it was, that opens and is gone.
  if (head && aC.w > 0.5) {
    float open = (1.0 - aC.x) * 3.0;
    size = 4.0 + (5.0 + aC.y * 2.0) * sqrt(min(1.0, open));
    vec3 cold = uStyle == 0 ? vec3(0.62, 0.86, 1.0) : hot;
    vColor = vec4(mix(vec3(1.0), cold, min(1.0, open * 1.5)), max(0.0, 1.0 - open));
  }
  gl_PointSize = floor(size) * uPixel;
}

// aA: longitude, latitude, heat, seed; aB: how far it spreads (rad).
void front() {
  float i = float(gl_VertexID);
  float beat = floor(uTime * 7.0 + aA.w * 9.0);
  float r1 = hash31(vec3(i, aA.w * 97.0, 1.0));
  float r2 = hash31(vec3(i, aA.w * 97.0, 2.0));
  float r3 = hash31(vec3(i, aA.w * 97.0, beat));
  if (r3 > 0.25 + aA.z) { hide(); return; }
  float lon = aA.x + (r1 - 0.5) * aB.x / max(0.3, cos(aA.y));
  float lat = aA.y + (r2 - 0.5) * aB.x;
  vec3 n = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  vec3 v = turned(n);
  gl_Position = project(v * (1.008 + 0.016 * aA.z * r3));
  // From white heat to embers, hotter where they fight harder.
  float cool = clamp(0.95 - aA.z * 0.7 + (r3 - 0.5) * 0.5, 0.0, 0.75);
  gl_PointSize = (r3 < 0.2 * aA.z ? 2.0 : 1.0) * uPixel;
  vColor = vec4(fireStep(cool), smoothstep(0.02, 0.15, v.z));
}

// aA: the pole of its orbit, its distance; aB: its start, its speed.
void satellite() {
  float i = float(gl_VertexID);
  vec3 pole = normalize(aA.xyz);
  vec3 e = normalize(cross(pole, vec3(0.31, 0.12, 0.94)));
  vec3 n = cross(pole, e);
  float at = aB.x + uTime * aB.y;
  int body = uCount - 5;
  vec3 col = uStyle == 1 ? vec3(0.30, 0.18, 0.09) : vec3(1.0, 0.70, 0.26);
  if (gl_VertexID < body) {
    // Its orbit, a dotted line that fades behind it.
    float back = i / float(body);
    float a = at - back * TAU * 0.62;
    gl_Position = project(e * cos(a) * aA.w + n * sin(a) * aA.w);
    gl_PointSize = uPixel;
    vColor = vec4(col, 0.55 * (1.0 - back));
    return;
  }
  // The body and its two panels.
  vec4 c = project(e * cos(at) * aA.w + n * sin(at) * aA.w);
  float k = i - float(body) - 2.0;
  c.xy += vec2(k * 2.0, 0.0) * uPixel * 2.0 / uView;
  gl_Position = c;
  gl_PointSize = (k == 0.0 ? 3.0 : 2.0) * uPixel;
  float blink = step(0.8, fract(uTime * 0.9 + aB.x));
  vColor = vec4(k == 0.0 ? mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 0.3, 0.2), blink) : col, 1.0);
}

void main() {
  if (uWhat == 0) flight();
  else if (uWhat == 1) front();
  else satellite();
  vColor.a *= uShown;
  vBig = gl_PointSize / uPixel;
}
