#version 300 es
precision highp float;

// A car of a train seen from near (TrainPass.ts): the same as plane.vert.glsl,
// at its own size on its rails. It shares the fragment shader of the units.

layout(location = 0) in vec2 aPos;

// Per-instance attributes, as those of unit.vert.glsl.
layout(location = 1) in vec4 aTo;
layout(location = 2) in vec4 aFrom;
layout(location = 3) in vec4 aWay;
layout(location = 4) in vec4 aOwner; // ownerID; how much of it is there, as the tick comes and at its end; which car + a number of its own, 0..1

uniform mat3  uCamera;
uniform float uShadow; // 1 = shadow pass
uniform float uZoom;   // screen pixels per tile

#include_glide
#include_pictures

out vec2 vHalo;
out vec2 vWorldPos;
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;
flat out float vHash;
flat out float vGlow;
flat out float vGone;
flat out float vWear;
flat out float vScars;
flat out float vLean;

// Side of a cell and top-left corner, for each size of picture.
const ivec3 BLOCKS[3] = ivec3[3](
  ivec3(48, 0, 0),
  ivec3(24, CARS * 48, 0),
  ivec3(12, CARS * 72, 0)
);

void main() {
  int car = int(aOwner.w);
  vAtlasCol = float(car);
  vOwnerID = aOwner.x;
  vGone = 1.0 - clamp(mix(aOwner.y, aOwner.z, uPart), 0.0, 1.0);
  vFlags = 0.0;
  vHash = fract(aOwner.w);
  vGlow = 0.0;
  vWear = 0.0;
  vScars = 0.0;
  vLean = 0.0;
  vHalo = vec2(2.0);

  vec2 at = glided(aFrom, aTo) + 0.5;
  // The largest picture the screen has room for (SHARP).
  float px = float(SPAN) * max(uZoom, 1e-4);
  int block = px >= 48.0 * SHARP ? 0 : px >= 24.0 * SHARP ? 1 : 2;
  ivec3 b = BLOCKS[block];
  b.y += car * b.x;
  // The light is up-left.
  if (uShadow > 0.5) at += vec2(0.2, 0.26);
  vec2 p = (aPos - 0.5) * (1.05 + 2.0 / px);
  picture(b, glided(aWay), false, p, vec2(1.0));
  vTexel = vSide / px;
  vWorldPos = at + p * float(SPAN);
  vec3 clip = uCamera * vec3(vWorldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
