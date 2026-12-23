#version 300 es
precision highp float;

// The ground under what stands on the land: a yard, a street, a field.

layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aRect; // x y w h, atlas pixels
// Its looks (see unpack), the only owner it shows on + 4096 * its least zoom
// in quarters, seed, when it was laid (s) or, below zero, when it goes
layout(location = 2) in vec4 aMore;

uniform mat3 uCamera;
uniform float uNow;
uniform float uZoom;

out vec2 vAt;              // atlas pixels
flat out vec4 vRect;
flat out int vKind;
flat out int vDress;
flat out float vWide;
flat out ivec2 vPaint;     // material, style
flat out int vWild;        // 1: it lies on nobody's land too
flat out uint vOwner;
flat out float vSeed;
flat out float vOpen;      // 0 not there, 1 all of it
flat out float vFar;       // 1 from so far that the houses are gone

void main() {
  int looks = int(aMore.x + 0.5);
  vKind = looks & 15;
  vDress = (looks >> 4) & 3;
  vWide = float((looks >> 6) & 7);
  vPaint = ivec2((looks >> 9) & 63, (looks >> 15) & 63);
  vWild = looks >> 21;
  int more = int(aMore.y + 0.5);
  vOwner = uint(more & 4095);
  float least = float(more >> 12) * 0.25;
  // From LONG_AGO on, a time below zero is the one it is taken up at.
  bool goes = aMore.w < 0.0 && aMore.w > float(LONG_AGO);
  vOpen = goes ? 1.0 - (uNow + aMore.w) / float(SINKS) : (uNow - aMore.w) / 0.5;
  vOpen = clamp(vOpen, 0.0, 1.0) * smoothstep(least * 0.85, least * 1.15, uZoom);
  vFar = 1.0 - smoothstep(1.8, 2.6, uZoom);
  vRect = aRect;
  vSeed = aMore.z;
  vAt = aRect.xy + aPos * aRect.zw;
  vec3 clip = uCamera * vec3(vAt / float(PX), 1.0);
  gl_Position = vOpen <= 0.0 ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(clip.xy, 0.0, 1.0);
}
