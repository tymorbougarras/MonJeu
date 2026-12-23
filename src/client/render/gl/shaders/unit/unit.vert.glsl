#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

// Per-instance attributes
layout(location = 1) in vec3 aInstPos;   // x, y, ownerID
layout(location = 2) in vec4 aInstFlags; // atlas column, flags, heading, heading a tick ago or, for a wreck, how far gone (uint8→float)
layout(location = 3) in vec2 aInstLast;  // x, y a tick ago

uniform mat3  uCamera;
uniform float uShadow;   // 1 = shadow pass: offset by the unit's height
uniform float uAlong;    // 0..1, how far into the current tick
uniform float uUnitSize; // tiles
uniform float uZoom;     // screen pixels per tile
uniform float uDpr;      // screen pixels per CSS pixel
uniform float uGlowScale; // how much wider than the unit its halo reaches

// Per atlas column: size (x uUnitSize), least size (CSS pixels), height above
// the ground (for its shadow), size of its medal (0: none, -1: it only passes).
uniform vec4 uLook[ATLAS_COLS];
uniform int  uPassing;    // 0: what only passes is left out, and medals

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
flat out float vGone;    // a wreck: 0..1, how far gone it is
flat out vec2 vAxis;     // the way its hull points
flat out float vWear;    // how hurt it is, 0..3 (units/Wear.ts)
flat out float vScars;   // 0..3, which set of scars it wears
flat out vec2 vBend;     // a ship: from its picture's heading to its own (cos, sin)
flat out float vLean;    // a ship that turns leans out of its curve: -1..1, to the right

void main() {
  float col = aInstFlags.x;
  int c = int(col + 0.5);
  vec4 look = uLook[c];
  if (uPassing == 0 && look.w < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }
  vAtlasCol = col;
  vOwnerID = aInstPos.z;
  vFlags = mod(aInstFlags.y, 16.0);
  vWear = mod(floor(aInstFlags.y / 16.0), 4.0);
  vScars = floor(aInstFlags.y / 64.0);
  vHash = aInstFlags.z / 256.0;

  // Units move once a tick: glide from one place to the next (Courses.ts).
  vec2 at = mix(aInstLast, aInstPos.xy, uAlong) + 0.5;

  float zoom = max(uZoom, 1e-4);
  float css = uDpr / zoom; // tiles per CSS pixel
  // Seen from afar, what fights wears a medal of a constant size, smaller
  // still when the whole world is in view.
  bool comes = vFlags > float(FLAG_COMES) - 0.1;
  bool wreck = vFlags > float(FLAG_SINKS) - 0.1 && !comes;
  bool falls = abs(vFlags - float(FLAG_FALLS)) < 0.1;
  vGone = wreck ? aInstFlags.w / 255.0 : comes ? 1.0 - aInstFlags.w / 255.0 : 0.0;
  // It turns as it goes, by the short way round.
  float swing = wreck || comes ? 0.0 : mod(aInstFlags.z - aInstFlags.w + 128.0, 256.0) - 128.0;
  float way = aInstFlags.z - swing * (1.0 - uAlong) + 256.0;
  float turn = way / 256.0 * 6.2831853;
  vAxis = vec2(cos(turn), sin(turn));
  bool medal = !wreck && look.w > 0.0 && uUnitSize < float(MEDAL_BELOW_PX) * css;
  if (medal && uPassing == 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (medal) vWear = 0.0;
  float size = medal
    ? look.w * float(MEDAL_PX) * css * mix(0.65, 1.0, smoothstep(0.4, 0.9, 1.0 / css))
    : max(uUnitSize * look.x, look.y * css);
  if (falls) size *= 1.0 - 0.5 * vGone;
  // A great ship is lifted out of the water by what blows up under it.
  bool breaks = abs(vFlags - float(FLAG_BREAKS)) < 0.1;
  float thrown = breaks ? sin(3.14159 * clamp((vGone - 0.115) / 0.09, 0.0, 1.0)) : 0.0;
  size *= 1.0 + 0.34 * thrown;
  // A plane that leaves climbs.
  bool leaves = abs(vFlags - float(FLAG_LEAVES)) < 0.1;
  bool whole = falls || leaves || abs(vFlags - float(FLAG_STAYS)) < 0.1;
  if (leaves) size *= 1.0 + 0.2 * vGone;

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
  int row = int(way * float(HEADINGS) / 256.0 + 0.5) % HEADINGS;
  vCell = b.yz + ivec2(c, row) * b.x;
  // A ship turns by smaller steps than its pictures, a quarter of one each.
  bool ship = !medal && c < SHIP_COLS;
  float step_ = 256.0 / float(HEADINGS);
  float bend = way - floor(way / step_ + 0.5) * step_;
  bend = ship ? floor(bend / step_ * 4.0 + 0.5) * step_ / 4.0 / 256.0 * 6.2831853 : 0.0;
  vBend = vec2(cos(bend), sin(bend));
  vLean = ship && !wreck ? clamp(-swing / float(FULL_LEAN), -1.0, 1.0) : 0.0;
  vSide = float(b.x);

  vGlow = col > float(GLOW_FIRST_COL) - 0.5 && col < float(GLOW_LAST_COL) + 0.5
    ? 1.0 : 0.0;
  // The two halves of a ship drift out of its cell.
  float scale = vGlow > 0.5 && uShadow < 0.5 ? uGlowScale
              : wreck && !whole ? (breaks ? 1.8 : 1.5) : 1.0;

  // The light is up-left, so shadows fall down-right, further for what flies.
  if (uShadow > 0.5) {
    float lift = medal ? 0.08 : falls ? look.z * (1.0 - vGone)
               : breaks ? look.z + 0.55 * thrown
               : leaves ? look.z * (1.0 + vGone) : look.z;
    at += vec2(0.55, 0.68) * size * lift;
    // Under water: nothing to cast one.
    if (abs(vFlags - float(FLAG_SUBMERGED)) < 0.1) size = 0.0;
    if (wreck && !whole && vGone > (breaks ? 0.2 : 0.12)) size = 0.0;
  }
  vec2 worldPos = at + (aPos - 0.5) * size * scale;
  vWorldPos = worldPos;
  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  vQuadPos = aPos;
  vCellUV = (aPos - 0.5) * scale + 0.5;
}
