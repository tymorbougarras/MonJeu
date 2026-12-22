#version 300 es
precision highp float;

// One building site.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // middle of its foot, seed, seconds born
layout(location = 2) in float aDay;   // 1 day, 0 night

uniform mat3 uCamera;
uniform float uNow;   // seconds of the game

out vec2 vAt;         // pixels of the picture
flat out float vFirst; // where its picture begins
flat out float vRise;
flat out float vDay;
flat out float vSeed;

void main() {
  vec2 size = vec2(WIDE, TALL);
  // The load goes up and down, one step in a few seconds.
  float step_ = mod(floor(uNow / 4.0 + aPlace.z * 40.0), 4.0);
  vFirst = (step_ > 2.5 ? 1.0 : step_) * size.x;
  bool turned = fract(aPlace.z * 7.0) > 0.5;
  vAt = vec2(turned ? 1.0 - aPos.x : aPos.x, aPos.y) * size;
  // It comes out of the ground row by row.
  vRise = floor(clamp((uNow - aPlace.w) / 3.0, 0.0, 1.0) * size.y);
  vDay = aDay;
  vSeed = aPlace.z;
  vec2 world = aPlace.xy + (vec2(aPos.x - 0.5, aPos.y - 1.0) * size) / float(PX);
  vec3 clip = uCamera * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
