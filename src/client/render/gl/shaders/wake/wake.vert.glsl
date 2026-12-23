#version 300 es
precision highp float;

// SovNation wakes: a ribbon behind each ship under way, one piece an instance
// (WakePass.layRibbon).
layout(location = 0) in vec2 aCorner; // 0..1: along the piece, across it
layout(location = 1) in vec4 aEnds;   // x, y of its near end, then of its far one (tiles)
layout(location = 2) in vec4 aAcross; // the way across at each
layout(location = 3) in vec4 aBody;   // how far behind each is; length, width of the ship (tiles)
layout(location = 4) in vec2 aPower;  // 0..1; tiles the ship makes during the tick

uniform mat3 uCamera;
uniform float uAlong; // 0..1, how far into the current tick
uniform float uPixel; // side of one drawn pixel, tiles

out vec2 vWorld;
out vec2 vLine;      // tiles: behind the middle of the ship, and to its right
flat out vec3 vBody; // length, width, power

#include_arms

void main() {
  vBody = vec3(aBody.zw, aPower.x);
  // Room for its two sides where they are the furthest apart.
  float wide = armAt(max(aBody.x, aBody.y) + 0.44 * aBody.z, aBody.z, aBody.w)
             + aBody.w + uPixel * 2.0;
  float side = (aCorner.y * 2.0 - 1.0) * wide;
  vec2 at = mix(aEnds.xy, aEnds.zw, aCorner.x);
  vWorld = at + mix(aAcross.xy, aAcross.zw, aCorner.x) * side + 0.5;
  // The ribbon lies still on the water: the ship moves along it.
  vLine = vec2(mix(aBody.x, aBody.y, aCorner.x) - aPower.y * (1.0 - uAlong), side);
  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
