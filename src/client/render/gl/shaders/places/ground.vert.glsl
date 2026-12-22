#version 300 es
precision highp float;

// The ground under what stands on the land: a block of streets, a field.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aRect; // x y w h, quarter tiles
layout(location = 2) in vec4 aMore; // kind, the only owner it shows on (0 all), seed, when it was laid (s), -when it goes

uniform mat3 uCamera;
uniform float uNow;

out vec2 vAt;           // quarter tiles
flat out vec4 vRect;
flat out float vKind;
flat out uint vOwner;
flat out float vSeed;
flat out float vOpen;      // 0 not there, 1 all of it

void main() {
  // From LONG_AGO on, a time below zero is the one it is taken up at.
  bool goes = aMore.w < 0.0 && aMore.w > float(LONG_AGO);
  vOpen = goes ? 1.0 - (uNow + aMore.w) / float(SINKS) : (uNow - aMore.w) / 0.5;
  vOpen = clamp(vOpen, 0.0, 1.0);
  vRect = aRect;
  vKind = aMore.x;
  vOwner = uint(aMore.y + 0.5);
  vSeed = aMore.z;
  vAt = aRect.xy + aPos * aRect.zw;
  vec3 clip = uCamera * vec3(vAt / float(PX), 1.0);
  gl_Position = vOpen <= 0.0 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(clip.xy, 0.0, 1.0);
}
