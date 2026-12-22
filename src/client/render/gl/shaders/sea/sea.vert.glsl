#version 300 es
precision highp float;

// What lives and lies in the seas: one quad a picture (passes/SeaPass.ts,
// sea/SeaPlan.ts). Nothing is moved by the game: each goes its rounds here.

layout(location = 0) in vec2 aPos;
// Its place or the middle of its rounds (tiles), its picture + 512 * its
// realm, shown from this zoom on
layout(location = 1) in vec4 aPlace;
// Its rounds: half their width and height, radians a second, where it starts
layout(location = 2) in vec4 aWay;
// How far to the side of the way, luck 0..1, seconds between two times it does
// what it does, and when
layout(location = 3) in vec4 aLife;
// How it moves (SeaPlan.ts: Way), how hurt (0 whole, 1 bleached, 2 dead), when
// it fled (or, under 0, came), and where to, radians
layout(location = 4) in vec4 aState;

uniform mat3 uCamera;
uniform float uNow;        // seconds of the game, 0 when nothing may move
uniform float uClock;      // the same, whatever happens
uniform float uZoom;       // screen pixels a tile
uniform vec2 uMapSize;
uniform float uGrain;      // atlas pixels to a pixel of the screen
uniform sampler2D uTable;  // 3 texels a picture: x y w h / frames, rate, turns / shadow, anchor, ahead

#include_season

out vec2 vAt;              // pixels of the picture, from its top left corner
out vec2 vTile;            // of the map
flat out vec4 vCell;       // where it is in the atlas: x y w h
flat out vec2 vShadow;
flat out float vShow;
flat out float vDry;       // 1 out of the water
flat out float vHigh;      // 1 over the land too
flat out float vRealm;
flat out float vHurt;
flat out float vSpread;    // of oil and silt: 0 when it begins, 1 when it is gone
flat out float vLuck;

const float TURN = 6.2831853;

bool frozenAt(vec2 at) {
  ivec2 t = clamp(ivec2(floor(at)), ivec2(0), ivec2(uMapSize) - 1);
  for (int i = 0; i < 5; i++) {
    ivec2 u = t + ivec2[5](ivec2(0), ivec2(5, 0), ivec2(-5, 0), ivec2(0, 5), ivec2(0, -5))[i];
    u = clamp(u, ivec2(0), ivec2(uMapSize) - 1);
    if (iceAt(u, float(u.y)) >= 0.0) return true;
  }
  return false;
}

// Where it is on its rounds then, and which way it heads (SeaPlan.ts: roundsAt).
vec2 along(float when, out vec2 heading) {
  float a = aWay.w + aWay.z * when;
  float b = 2.0 * a + aLife.y * 6.2832;
  float c = 2.0 * a + aLife.y * 11.7;
  vec2 at = aWay.xy * vec2(cos(a) + 0.34 * cos(b), sin(a) + 0.34 * sin(c));
  heading = aWay.xy * vec2(-sin(a) - 0.68 * sin(b), cos(a) + 0.68 * cos(c));
  heading = normalize(heading + 1e-5) * (aWay.z < 0.0 ? -1.0 : 1.0);
  return aPlace.xy + at + aLife.x * vec2(-heading.y, heading.x);
}

void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  int name = int(aPlace.z + 0.5);
  int row = name & 511;
  vec4 cell = texelFetch(uTable, ivec2(0, row), 0);
  vec4 moves = texelFetch(uTable, ivec2(1, row), 0);
  vec4 holds = texelFetch(uTable, ivec2(2, row), 0);
  int way = int(aState.x + 0.5);

  vShow = smoothstep(aPlace.w * 0.92, aPlace.w * 1.12, uZoom);
  // Drawn by hand, twelve pictures a second.
  float now = floor(uNow * 12.0) / 12.0;
  float when = now - aLife.w;
  float turn = aLife.z > 0.0 ? floor(when / aLife.z) : 0.0;
  float since = when - turn * aLife.z;

  vec2 heading = vec2(cos(aWay.w), sin(aWay.w));
  vec2 at = aPlace.xy;
  float frame = mod(floor(now * moves.y + aLife.y * 97.0), moves.x);
  float jump = 0.0;
  vDry = 0.0;
  vSpread = -1.0;
  if (way == WAY_SINKS || way == WAY_SPREADS) {
    float age = uClock - aLife.w;
    float part = age / aLife.z;
    if (part < 0.0 || part >= 1.0) return;
    if (way == WAY_SPREADS) {
      vSpread = part;
    } else {
      // First the ship itself goes down (units/Wrecks.ts).
      frame = min(2.0, floor(part * 4.0));
      vShow *= smoothstep(3.0, 9.0, age) * (1.0 - smoothstep(0.8, 1.0, part));
    }
  } else if (way == WAY_AGED) {
    frame = aLife.z;
  } else if (way == WAY_MARKS || way == WAY_FOLLOWS) {
    float lasts = moves.x / moves.y;
    if (since > lasts) return;
    frame = min(floor(since * moves.y), moves.x - 1.0);
    at = along(way == WAY_MARKS ? turn * aLife.z + aLife.w : now, heading);
    at += heading * holds.w;
  } else if (way != WAY_STILL && way != WAY_ONICE) {
    at = along(now, heading);
    if (way == WAY_LEAPS && since < LEAP) {
      float j = since / LEAP;
      jump = 4.0 * j * (1.0 - j);
      vDry = 1.0;
    } else if (way == WAY_DIVES) {
      vShow *= 1.0 - smoothstep(19.0, 23.0, since) * (1.0 - smoothstep(aLife.z - 9.0, aLife.z - 4.0, since));
    } else if (way == WAY_FLIES) {
      vDry = 1.0;
      // It beats its wings, then glides.
      if (fract(now * 0.11 + aLife.y + aLife.w) > 0.55) frame = 0.0;
    }
  }
  if (aState.z > 0.0) {
    float fled = max(0.0, now - aState.z);
    heading = vec2(cos(aState.w), sin(aState.w));
    // A start, then as fast as it can.
    at += heading * min(fled, 6.0) * mix(3.0, 5.5, aLife.y);
    vShow *= 1.0 - smoothstep(1.8, 4.2, fled);
  } else if (aState.z < 0.0) {
    vShow *= smoothstep(0.0, 4.0, now + aState.z);
  }
  if (vShow <= 0.02 || frozenAt(at) != (way == WAY_ONICE)) return;

  float side = 0.0;
  if (moves.z > 1.0) {
    side = mod(floor(atan(heading.y, heading.x) / TURN * moves.z + 0.5), moves.z);
  }
  vCell = vec4(cell.x + frame * cell.z, cell.y + side * cell.w, cell.zw);
  vShadow = holds.xy + jump * vec2(5.0, 10.0);
  vHigh = way == WAY_FLIES ? 1.0 : 0.0;
  vRealm = float(name >> 9);
  vHurt = aState.y;
  vLuck = aLife.y;
  vAt = aPos * (cell.zw + vShadow);
  // Whole pixels only.
  vec2 corner = floor(at * float(PX) + 0.5) - vec2(floor(cell.z * 0.5), holds.z);
  corner.y -= floor(jump * 9.0);
  vTile = (corner + vAt) / float(PX);
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
