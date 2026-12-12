#version 300 es
precision highp float;

// One vertex of the map sheet, at map coords aUV (0..1). It sits where the
// flat camera puts it, or on the globe, or in between (uMorph): the map
// rolls up around the sphere as the view zooms out.

layout(location = 0) in vec2 aUV;

uniform mat3 uCamera;   // flat world -> clip
uniform vec2 uMapSize;  // tiles
uniform vec2 uView;     // canvas px
uniform float uMorph;   // 0 flat .. 1 globe
uniform float uFront;   // longitude (rad) facing the viewer
uniform float uTilt;    // tilt of the north pole toward the viewer (rad)
uniform float uRadius;  // globe radius in canvas px
uniform float uLift;    // globe centre raised by this (clip units)

out vec2 vUV;
out vec3 vNormal;

const float PI = 3.14159265;

void main() {
  vUV = aUV;
  vec3 flatClip = uCamera * vec3(aUV * uMapSize, 1.0);

  float lon = (aUV.x - 0.5) * 2.0 * PI - uFront;
  float lat = (0.5 - aUV.y) * PI;
  vec3 p = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  // Tilt: rotate about the x axis so the north shows a little.
  float ct = cos(uTilt), st = sin(uTilt);
  p = vec3(p.x, p.y * ct - p.z * st, p.y * st + p.z * ct);
  vNormal = p;

  vec2 globeClip = p.xy * uRadius * 2.0 / uView + vec2(0.0, uLift);
  float e = uMorph;
  vec2 pos = mix(flatClip.xy, globeClip, e);
  // Far side goes behind (depth), so the near side always wins.
  float depth = mix(0.0, -p.z * 0.5, e);
  gl_Position = vec4(pos, depth, 1.0);
}
