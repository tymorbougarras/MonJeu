#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

// Per-instance attributes
layout(location = 1) in vec3 aInstPos;   // x, y, ownerID
layout(location = 2) in vec3 aInstFlags; // atlas column, flags, heading (uint8→float)
layout(location = 3) in vec2 aInstLast;  // x, y a tick ago

uniform mat3  uCamera;
uniform float uShadow;   // 1 = shadow pass: offset by the unit's height
uniform float uAlong;    // 0..1, how far into the current tick
uniform float uUnitSize; // tiles
uniform float uZoom;     // screen pixels per tile
uniform float uDpr;      // screen pixels per CSS pixel
uniform float uGlowScale; // how much wider than the unit its halo reaches

// Per atlas column: size (x uUnitSize), least size (CSS pixels), height above
// the ground (for its shadow), size of its medal (0: none).
uniform vec4 uLook[ATLAS_COLS];

out vec2 vQuadPos;  // quad coords [0,1], halo included
out vec2 vCellUV;   // cell coords [0,1]; outside is halo only
out vec2 vWorldPos; // tile coords, for the train effect's gradient
flat out ivec2 vCell;    // top-left corner of its picture in the atlas
flat out float vSide;    // side of that picture, atlas pixels
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;
flat out float vHash;    // its heading, 0..1: shifts the blinking from one to the next
flat out float vGlow;    // strength of the halo, 0 for most

void main() {
  float col = aInstFlags.x;
  int c = int(col + 0.5);
  vec4 look = uLook[c];
  vAtlasCol = col;
  vOwnerID = aInstPos.z;
  vFlags = aInstFlags.y;
  vHash = aInstFlags.z / 256.0;

  // Units move tile by tile, once a tick: glide from one to the next.
  vec2 at = mix(aInstLast, aInstPos.xy, uAlong) + 0.5;

  float zoom = max(uZoom, 1e-4);
  float css = uDpr / zoom; // tiles per CSS pixel
  // Seen from afar, what counts wears a medal of a constant size.
  bool medal = look.w > 0.0 && uUnitSize < float(MEDAL_BELOW_PX) * css;
  float size = medal
    ? look.w * max(uUnitSize, float(MEDAL_LEAST_PX) * css)
    : max(uUnitSize * look.x, look.y * css);

  // The largest picture that still has a screen pixel for each of its own.
  float px = size * zoom;
  int block = medal ? 3 : px >= 64.0 * 1.15 ? 0 : px >= 32.0 * 1.1 ? 1 : 2;
  const ivec3 BLOCKS[4] = ivec3[4](
    ivec3(64, 0, 0),
    ivec3(32, ATLAS_COLS * 64, 0),
    ivec3(16, ATLAS_COLS * 96, 0),
    ivec3(MEDAL_CELL, ATLAS_COLS * 64, HEADINGS * 32)
  );
  ivec3 b = BLOCKS[block];
  int row = int(aInstFlags.z * float(HEADINGS) / 256.0 + 0.5) % HEADINGS;
  vCell = b.yz + ivec2(c, row) * b.x;
  vSide = float(b.x);

  vGlow = col > float(GLOW_FIRST_COL) - 0.5 && col < float(GLOW_LAST_COL) + 0.5
    ? 1.0 : 0.0;
  float scale = vGlow > 0.5 && uShadow < 0.5 ? uGlowScale : 1.0;

  // The light is up-left, so shadows fall down-right, further for what flies.
  if (uShadow > 0.5) {
    float lift = medal ? 0.08 : look.z;
    at += vec2(0.55, 0.68) * size * lift;
    // Under water: nothing to cast one.
    if (abs(vFlags - float(FLAG_SUBMERGED)) < 0.1) size = 0.0;
  }
  vec2 worldPos = at + (aPos - 0.5) * size * scale;
  vWorldPos = worldPos;
  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  vQuadPos = aPos;
  vCellUV = (aPos - 0.5) * scale + 0.5;
}
