#version 300 es
precision highp float;
precision highp usampler2D;

// What stands on the land: one quad a picture, its foot on the map.

layout(location = 0) in vec2 aPos;
// Its top left corner (atlas pixels), its picture + 256 * its owner when it is
// out on the water, its style + 64 * its state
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
uniform float uAmbient;

out vec2 vAt;              // atlas pixels
flat out vec4 vCell;       // x0 y0 x1 y1 of its frame
flat out float vOwner;
flat out float vSeed;
flat out float vStyle;
flat out float vState;     // Plan.ts: State
flat out float vShow;
flat out float vDay;       // 1 day, 0 night
flat out float vRaise;     // rows of the picture still under the ground
out float vRow;

const float PI = 3.14159265;

void main() {
  int name = int(aPlace.z + 0.5);
  int row = name & 255;
  vec4 cell = texelFetch(uTable, ivec2(0, row), 0);
  vec4 more = texelFetch(uTable, ivec2(1, row), 0);
  vec2 foot = (aPlace.xy + more.xy) / float(PX);

  // It flies the colours of whoever holds its land; on nobody's, it is gone.
  ivec2 t = ivec2(floor(foot - vec2(0.0, 0.3)));
  uint owner = uint(name >> 8);
  if (owner == 0u) owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  float age = uNow - aLife.z;
  float sunk = aLife.w > 0.0 ? clamp((uNow - aLife.w) / float(SINKS), 0.0, 1.0) : 0.0;
  vShow = smoothstep(aLife.y * 0.85, aLife.y * 1.15, uZoom);
  if (owner == 0u || age < 0.0 || sunk >= 1.0 || vShow <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  int looks = int(aPlace.w + 0.5);
  vStyle = float(looks & 63);
  vState = float(looks >> 6);
  // What is switched off stands still.
  float clock = vState == 1.0 ? 0.0 : floor(uNow * float(FRAMES_A_SECOND));
  float frame = mod(clock + aLife.x, more.z);
  vCell = vec4(cell.x + frame * cell.z, cell.y, cell.x + (frame + 1.0) * cell.z, cell.y + cell.w);
  vAt = vCell.xy + aPos * cell.zw;
  vRow = aPos.y * cell.w;
  // It goes up row by row out of its plot, then settles.
  float grown = clamp(age / (0.35 + cell.w * 0.03), 0.0, 1.0);
  vRaise = floor(max(1.0 - grown, sunk * sunk) * (more.y - more.w * 0.5));
  vOwner = float(owner);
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

  vec2 world = (aPlace.xy + aPos * cell.zw + vec2(0.0, vRaise)) / float(PX);
  vec3 clip = uCamera * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
