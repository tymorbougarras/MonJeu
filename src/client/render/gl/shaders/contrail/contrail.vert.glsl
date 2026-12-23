#version 300 es
precision highp float;

// A piece of the white thread behind a plane (units/Trails.ts): a slab around
// the line between its two ends, with room for a whole pixel on each side.

layout(location = 0) in vec2 aPos;    // 0..1 along, 0..1 across
layout(location = 1) in vec4 aEnds;   // from, to: tiles
layout(location = 2) in vec4 aTimes;  // when each end was left, ticks; how strong it is there
layout(location = 3) in vec4 aLook;   // which way it went at each end, radians; ticks it lasts; tiles across

uniform mat3  uCamera;
uniform float uPixel;  // side of a drawn pixel, tiles
uniform float uNow;    // ticks

out vec2 vWorld;
flat out vec4 vEnds;
flat out vec4 vTimes;
flat out vec4 vLook;

void main() {
  vEnds = aEnds + 0.5;
  vTimes = aTimes;
  vLook = aLook;
  // Not there yet, or gone.
  if (aTimes.x > uNow || aTimes.y + aLook.z < uNow) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec2 way = vEnds.zw - vEnds.xy;
  float far = length(way);
  way = far > 1e-4 ? way / far : vec2(1.0, 0.0);
  float room = max(aLook.w, uPixel) * 1.4 + uPixel * 1.5;
  vec2 mid = aPos.x < 0.5 ? vEnds.xy - way * room : vEnds.zw + way * room;
  vWorld = mid + vec2(-way.y, way.x) * (aPos.y * 2.0 - 1.0) * room;
  gl_Position = vec4((uCamera * vec3(vWorld, 1.0)).xy, 0.0, 1.0);
}
