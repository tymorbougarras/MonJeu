// The sheet of map that curls into a ball: the same sums as GlobeShape.ts.
// Lengths are in radii of the closed ball, x right, y up, z toward the eye.
const float PI = 3.14159265;
const float EYE = 7.0;
const float EDGE = 0.0098;

uniform float uCurl;    // 0 flat .. 1 a whole ball
uniform vec2 uTurn;     // spin about the poles' axis, tilt (rad)
uniform float uScale;   // canvas px per radius
uniform vec2 uView;     // canvas px
uniform vec2 uCentre;   // canvas px from the middle, y up

vec3 turned(vec3 p) {
  float c = cos(uTurn.x), s = sin(uTurn.x);
  p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  float ct = cos(uTurn.y), st = sin(uTurn.y);
  return vec3(p.x, ct * p.y - st * p.z, st * p.y + ct * p.z);
}

vec4 project(vec3 p) {
  float w = EYE / (EYE - (p.z - uCurl));
  vec2 px = p.xy * uScale * w + uCentre;
  return vec4(px * 2.0 / uView, -p.z * 0.1, 1.0);
}

// The place of the map (u, v) that the mesh point s shows: the dark margins
// of the map go as the ball closes.
vec2 mapPlace(vec2 s) {
  float e = EDGE * uCurl;
  return vec2(e + s.x * (1.0 - 2.0 * e), s.y);
}

// Mesh point s (0..1 across the sheet), raised by `lift`: where it is, and
// which way it faces.
void sheetPoint(vec2 s, float lift, out vec3 pos, out vec3 nor) {
  float k = max(uCurl, 3e-4);
  vec2 a = vec2((s.x - 0.5) * 2.0 * PI, (0.5 - s.y) * PI) * k;
  float r = 1.0 / k;
  vec3 n = vec3(cos(a.y) * sin(a.x), sin(a.y), cos(a.y) * cos(a.x));
  pos = turned(n * (r + lift) - vec3(0.0, 0.0, r - uCurl));
  nor = turned(n);
}
