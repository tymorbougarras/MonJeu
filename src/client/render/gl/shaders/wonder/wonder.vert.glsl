#version 300 es
precision highp float;

// The medal of a wonder of the world: what is left of it from afar, a coin
// over its place. Up close the monument itself is drawn (Landmarks.ts), and
// the coin only comes, above it, while somebody is earning it.

layout(location = 0) in vec2 aPos;
// The middle of its plot and the top of the monument (tiles), its number
layout(location = 1) in vec4 aPlace;
// Small id of who has it, the tick they took it, seconds of uNow when it
// changed hands and when it began to pay (far ahead: it doesn't)
layout(location = 2) in vec4 aState;

uniform mat3 uCamera;
uniform float uZoom;   // screen pixels a tile
uniform float uDpr;
uniform float uNow;    // seconds
uniform float uTick;

out vec2 vAt;          // medal pixels from its middle
flat out float vWonder;
flat out float vOwner;
flat out float vGot;   // 0..1: how much of its two minutes has passed
flat out float vPays;  // seconds since it began to pay, below 0: it doesn't
flat out float vTaken; // seconds since it changed hands
flat out float vShow;

void main() {
  float css = uZoom / uDpr;
  vWonder = aPlace.w;
  vOwner = aState.x;
  vTaken = uNow - aState.z;
  vPays = max(uNow - aState.w, -1.0);
  vGot = vOwner < 0.5 ? 0.0 : vPays >= 0.0 ? 1.0 : clamp((uTick - aState.y) / float(HOLD), 0.0, 1.0);

  // Near enough to see the monument, the coin leaves it alone.
  float near = smoothstep(1.7, 2.3, css);
  bool counting = vOwner > 0.5 && vPays < 0.0;
  float stays = counting ? 1.0 : vPays >= 0.0 ? 1.0 - smoothstep(3.0, 4.0, vPays) : 0.0;
  vShow = mix(vOwner > 0.5 ? 1.0 : 0.85, stays, near);
  if (vShow <= 0.01) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  // One pixel of the coin, in screen pixels: a small one, that grows for the
  // moment it changes hands or begins to pay.
  float news = max(1.0 - smoothstep(1.2, 2.0, vTaken), vPays < 0.0 ? 0.0 : 1.0 - smoothstep(3.0, 4.0, vPays));
  float px = uDpr * mix(0.5, 1.0, news);
  // It jumps when it changes hands, and turns to gold with a leap.
  float hop = max(1.0 - vTaken / 0.45, vPays < 0.0 ? 0.0 : 1.0 - vPays / 0.6);
  hop = hop > 0.0 && hop < 1.0 ? sin(hop * 3.14159) : 0.0;
  vec2 middle = vec2(aPlace.x, mix(aPlace.y, aPlace.z - 18.0 * px / uZoom, near));
  middle.y -= hop * 7.0 * px / uZoom;
  // Its pixels are the screen's: no shimmer while the map glides.
  vAt = (aPos - 0.5) * float(SIDE);
  vec3 clip = uCamera * vec3(middle + vAt * px / uZoom, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
