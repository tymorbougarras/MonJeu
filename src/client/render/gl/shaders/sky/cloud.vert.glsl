#version 300 es
precision highp float;

// One shower, or one small cloud: a rectangle that holds its outline.

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aPlace;  // middle, half its size, tiles
layout(location = 2) in vec4 aLook;   // outline, strength, kind, 1 mirrored
layout(location = 3) in float aDay;   // 1 day, 0 night
layout(location = 4) in vec4 aFrame;  // what its outline fills of that, 0..1

uniform mat3 uCamera;
uniform float uPixel;   // side of a drawn pixel, tiles

out vec2 vAt;           // tiles from the middle
flat out vec2 vHalf;
flat out vec4 vLook;
flat out float vDay;
flat out vec2 vMiddle;

void main() {
  // It moves by whole pixels, and its own pixels with it.
  vMiddle = floor(aPlace.xy / uPixel + 0.5) * uPixel;
  vHalf = aPlace.zw;
  vLook = aLook;
  vDay = aDay;
  vec2 at = mix(aFrame.xy, aFrame.zw, aPos);
  if (aLook.w > 0.5) at.x = 1.0 - at.x;
  vAt = (at * 2.0 - 1.0) * aPlace.zw;
  vec3 clip = uCamera * vec3(vMiddle + vAt, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
