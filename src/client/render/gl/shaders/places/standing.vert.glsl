#version 300 es
precision highp float;
precision highp usampler2D;

// What stands on the land: one quad a picture, its foot on the map.

layout(location = 0) in vec2 aPos;
// Its top left corner (atlas pixels), its picture + 1024 * its owner when it is
// out on the water, its style + 64 * its state + 256 if nobody built it +
// 512 * how far it wanders + 8192 if it only shows now and then + 16384 if it
// is a boat + 32768 if it is a station
layout(location = 1) in vec4 aPlace;
// Seed 0..255, shown from this zoom on, when it went up (seconds), when it
// sinks (0 never)
layout(location = 2) in vec4 aLife;

uniform mat3 uCamera;
uniform float uNow;       // seconds
uniform float uZoom;      // screen pixels a tile
uniform vec2 uMapSize;
uniform usampler2D uTiles;
uniform sampler2D uTable;  // 2 texels a picture: x y w h / foot x y, frames, plot depth
uniform int uSunMode;      // as in composite.frag.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform sampler2D uLamps;     // R: by square of the map, then by country
uniform ivec2 uLampsAt;       // squares across it, where the countries begin
uniform float uAmbient;

#include_season
#include_influence

out vec2 vAt;              // atlas pixels
flat out vec4 vCell;       // x0 y0 x1 y1 of its frame
flat out float vOwner;
flat out float vSeed;
flat out float vStyle;
flat out float vState;     // Plan.ts: State
flat out float vShow;
flat out float vDay;       // 1 day, 0 night
flat out float vRaise;     // rows of the picture still under the ground
flat out float vSnow;      // 1 when snow lies there
flat out float vTurned;    // 1 when its leaves have turned
flat out float vLit;       // 1: as many windows lit as usual
out float vRow;

const float PI = 3.14159265;

// Frozen, or as good as: the ice is drawn some tiles beyond where it is.
bool frozenAt(ivec2 t) {
  for (int i = 0; i < 5; i++) {
    ivec2 at = t + ivec2[5](ivec2(0), ivec2(9, 0), ivec2(-9, 0), ivec2(0, 9), ivec2(0, -9))[i];
    at = clamp(at, ivec2(0), ivec2(uMapSize) - 1);
    if (iceAt(at, float(t.y)) >= 0.0) return true;
  }
  return false;
}

void main() {
  int name = int(aPlace.z + 0.5);
  int row = name & 1023;
  vec4 cell = texelFetch(uTable, ivec2(0, row), 0);
  vec4 more = texelFetch(uTable, ivec2(1, row), 0);
  int looks = int(aPlace.w + 0.5);
  bool wild = (looks & 256) != 0;
  bool rare = (looks & 8192) != 0;
  bool boat = (looks & 16384) != 0;
  bool station = (looks & 32768) != 0;

  // Beasts and boats wander: round and round, now slower, now faster.
  vec2 away = vec2(0.0);
  bool back = false;
  float roam = float((looks >> 9) & 15) * float(ROAM);
  if (roam > 0.0) {
    float a = uNow * 2.6 / roam + aLife.x * 0.0982;
    a += 0.8 * sin(a * 0.7 + aLife.x);
    away = floor(roam * vec2(cos(a), 0.5 * sin(a)) + 0.5);
    back = sin(a) > 0.0;
  }
  vec2 foot = (aPlace.xy + more.xy + away) / float(PX);

  // It flies the colours of whoever holds its land; on nobody's, it is gone.
  // A station is that of the tile its tracks run over (place_rail.py), 12 rows
  // from the north of its plot.
  float up = station ? more.w - 12.0 : 0.3 * float(PX);
  ivec2 t = ivec2(floor(foot - vec2(0.0, up / float(PX))));
  uint owner = uint(name >> 10);
  if (owner == 0u) owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  float age = uNow - aLife.z;
  float sunk = aLife.w > 0.0 ? clamp((uNow - aLife.w) / float(SINKS), 0.0, 1.0) : 0.0;
  vShow = smoothstep(aLife.y * 0.85, aLife.y * 1.15, uZoom);
  if ((owner == 0u && !wild) || age < 0.0 || sunk >= 1.0 || vShow <= 0.0 ||
      (boat && frozenAt(t))) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  vStyle = float(looks & 63);
  vState = float((looks >> 6) & 3);
  // No power, no light: town by town, whoever built it.
  if (uInfluenceNow >= 0.0 && owner != 0u && vState == 0.0) {
    vec4 cut = texelFetch(uInfluence, ivec2(int(owner), 0), 0);
    if (cut.x >= 0.0 && uInfluenceNow >= cut.x) {
      float reach = texelFetch(uInfluence, ivec2(int(owner), 1), 0).x;
      vState = step(0.5, cutLevel(cutTimes(cut, reach, districtOf(foot))));
    }
  }
  // What is switched off stands still.
  float clock = vState == 1.0 ? 0.0 : floor(uNow * float(FRAMES_A_SECOND));
  float frame = mod(clock + aLife.x, more.z);
  if (rare) {
    // Once through its pictures, then nothing for a good while.
    frame = mod(floor(uNow * 3.0) + aLife.x * 5.0, more.z * 6.0);
    if (frame >= more.z) {
      gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
      return;
    }
  }
  vCell = vec4(cell.x + frame * cell.z, cell.y, cell.x + (frame + 1.0) * cell.z, cell.y + cell.w);
  vAt = vCell.xy + vec2(back ? 1.0 - aPos.x : aPos.x, aPos.y) * cell.zw;
  vRow = aPos.y * cell.w;
  // It goes up row by row out of its plot, then settles.
  float grown = clamp(age / (0.35 + cell.w * 0.03), 0.0, 1.0);
  vRaise = floor(max(1.0 - grown, sunk * sunk) * (more.y - more.w * 0.5));
  vOwner = float(owner);
  float north = northOf(foot.y);
  vSnow = snowAt(ivec2(floor(foot)));
  vTurned = fract(aLife.x * 0.3819) < turningAt(north) * 0.85 ? 1.0 : 0.0;
  vSeed = aLife.x;

  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  if (uSunMode == 1) {
    vec2 w = foot / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    level = floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  }
  vDay = level;
  // Towns behind a front black out, rich countries shine (Fortunes.ts).
  vLit = 1.0;
  if (uLampsAt.x > 0 && level < 0.55) {
    int o = int(owner);
    float here = texelFetch(uLamps, ivec2(foot) / CELL, 0).r;
    float whole = texelFetch(uLamps, ivec2(o % uLampsAt.x, uLampsAt.y + o / uLampsAt.x), 0).r;
    vLit = max(DIMMEST, here * whole * BRIGHTEST);
  }

  vec2 world = (aPlace.xy + away + aPos * cell.zw + vec2(0.0, vRaise)) / float(PX);
  vec3 clip = uCamera * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
