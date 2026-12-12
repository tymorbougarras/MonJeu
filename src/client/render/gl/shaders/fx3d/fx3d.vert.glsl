#version 300 es
precision highp float;

// SovNation 3D effects, one instanced quad each:
//   kind 0 — a SAM missile's smoke trail segment, from aA.xy to aA.zw
//   kind 1 — an interception burst at aA.xy
//   kind 2 — a nuclear mushroom cloud standing on aA.xy
layout(location = 0) in vec2 aPos;  // 0..1
layout(location = 1) in vec4 aA;    // x0, y0, x1, y1 (tiles)
layout(location = 2) in vec4 aB;    // kind, birth (ms), size (tiles), seed

uniform mat3 uCamera;
uniform float uNow;

out vec2 vLocal;
flat out float vKind;
flat out float vAge;   // seconds
flat out float vSeed;
flat out float vSize;

void main() {
  float kind = aB.x;
  vKind = kind;
  vAge = (uNow - aB.y) / 1000.0;
  vSeed = aB.w;
  vSize = aB.z;
  vec2 world;
  if (kind < 0.5) {
    // Along the segment, widening as the smoke spreads.
    vec2 d = aA.zw - aA.xy;
    float len = max(length(d), 1e-3);
    vec2 dir = d / len;
    vec2 nrm = vec2(-dir.y, dir.x);
    float w = aB.z * (0.6 + vAge * 1.2);
    vLocal = vec2(aPos.x, aPos.y * 2.0 - 1.0);
    world = mix(aA.xy, aA.zw, aPos.x) + 0.5 + nrm * (aPos.y * 2.0 - 1.0) * w;
  } else if (kind < 1.5) {
    vLocal = aPos * 2.0 - 1.0;
    world = aA.xy + 0.5 + vLocal * aB.z;
  } else {
    // The cloud stands up from its ground point: x in -1.35..1.35, y (up) from
    // -0.7 (below, for the base surge) to 2.6 (the top of the cap).
    vLocal = vec2((aPos.x * 2.0 - 1.0) * 1.35, mix(2.6, -0.7, aPos.y));
    world = aA.xy + 0.5 + vec2(vLocal.x, -vLocal.y) * aB.z;
  }
  vec3 clip = uCamera * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
