#version 300 es
precision highp float;

// A flash of lightning: the bolt over its foot, and its light on the cloud.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // foot, tiles; age, seconds; power
layout(location = 2) in vec2 aLook;   // which bolt, 1 mirrored

uniform mat3 uCamera;
uniform float uPixel;
uniform float uReach;   // of its light, tiles

out vec2 vAt;           // pixels from the foot
flat out vec4 vBolt;    // age, power, which, mirrored

void main() {
  vec2 foot = (floor(aPlace.xy / uPixel) + 0.5) * uPixel;
  // Square and wide enough for its light, higher than the bolt.
  vec2 half_ = vec2(max(uReach, float(BOLT_H + 2) * uPixel));
  vAt = (aPos * 2.0 - 1.0) * half_ / uPixel;
  vBolt = vec4(aPlace.zw, aLook);
  vec3 clip = uCamera * vec3(foot + vAt * uPixel, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
