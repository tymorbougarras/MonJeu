#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

// Per-instance attributes. Where it is to be at the end of the tick and where
// it showed as it came, tiles and tiles a tick; the same for its heading.
layout(location = 1) in vec4 aTo;
layout(location = 2) in vec4 aFrom;
layout(location = 3) in vec4 aWay;   // radians: to, its speed, from, its speed
layout(location = 4) in vec3 aOwner; // ownerID; how much of it is there, as the tick comes and at its end
layout(location = 5) in vec4 aFlags; // atlas column, flags, two numbers of its own (uint8→float)

uniform mat3  uCamera;
uniform float uShadow;   // 1 = shadow pass: offset by the unit's height
uniform float uUnitSize; // tiles
uniform float uZoom;     // screen pixels per tile
uniform float uDpr;      // screen pixels per CSS pixel
uniform float uGlowScale; // how much wider than the unit its halo reaches

// Per atlas column: size (x uUnitSize), least size (CSS pixels), height above
// the ground (for its shadow), size of its medal (0: none, -1: it only passes).
uniform vec4 uLook[ATLAS_COLS];
uniform int  uPassing;    // 0: what only passes is left out, and medals

#include_glide
#include_pictures

out vec2 vHalo;     // -1..1 across its halo
out vec2 vWorldPos; // tile coords, for the train effect's gradient
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;
flat out float vHash;    // a number of its own, 0..1: shifts the blinking from one to the next
flat out float vGlow;    // strength of the halo, 0 for most
flat out float vGone;    // a wreck: 0..1, how far gone it is
flat out float vWear;    // how hurt it is, 0..3 (units/Wear.ts)
flat out float vScars;   // 0..3, which set of scars it wears
flat out float vLean;    // for planes only
flat out float vHeel;    // a ship that turns leans out of its curve: -1..1, to the right

void main() {
  float col = aFlags.x;
  int c = int(col + 0.5);
  vec4 look = uLook[c];
  if (uPassing == 0 && look.w < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }
  vAtlasCol = col;
  vOwnerID = aOwner.x;
  vFlags = mod(aFlags.y, 16.0);
  vWear = mod(floor(aFlags.y / 16.0), 4.0);
  vHash = aFlags.z / 256.0;
  vScars = mod(aFlags.z, 4.0);
  vLean = 0.0;

  vec2 at = glided(aFrom, aTo) + 0.5;
  float way = glided(aWay);

  float zoom = max(uZoom, 1e-4);
  float css = uDpr / zoom; // tiles per CSS pixel
  // Seen from afar, what fights wears a medal of a constant size, smaller
  // still when the whole world is in view.
  bool wreck = vFlags > float(FLAG_SINKS) - 0.1;
  bool falls = abs(vFlags - float(FLAG_FALLS)) < 0.1;
  vGone = wreck ? aFlags.w / 255.0
                : 1.0 - clamp(mix(aOwner.y, aOwner.z, uPart), 0.0, 1.0);
  bool medal = !wreck && look.w > 0.0 && uUnitSize < float(MEDAL_BELOW_PX) * css;
  if (medal && uPassing == 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (medal) vWear = 0.0;
  float size = medal
    ? look.w * float(MEDAL_PX) * css * mix(0.65, 1.0, smoothstep(0.4, 0.9, 1.0 / css))
    : max(uUnitSize * look.x, look.y * css);
  // The largest picture the screen has room for (SHARP): the same one whatever
  // happens to it.
  float px = size * zoom;
  int block = medal ? 3 : px >= 64.0 * SHARP ? 0 : px >= 32.0 * SHARP ? 1 : 2;
  if (falls) size *= 1.0 - 0.5 * vGone;
  // A great ship is lifted out of the water by what blows up under it.
  bool breaks = abs(vFlags - float(FLAG_BREAKS)) < 0.1;
  float thrown = breaks ? sin(3.14159 * clamp((vGone - 0.115) / 0.09, 0.0, 1.0)) : 0.0;
  size *= 1.0 + 0.34 * thrown;
  // A plane that leaves climbs.
  bool leaves = abs(vFlags - float(FLAG_LEAVES)) < 0.1;
  bool whole = falls || leaves || abs(vFlags - float(FLAG_STAYS)) < 0.1;
  if (leaves) size *= 1.0 + 0.2 * vGone;

  const ivec3 BLOCKS[4] = ivec3[4](
    ivec3(64, 0, 0),
    ivec3(32, ATLAS_COLS * 64, 0),
    ivec3(16, ATLAS_COLS * 96, 0),
    ivec3(MEDAL_CELL, ATLAS_COLS * 64, HEADINGS * 32)
  );
  ivec3 b = BLOCKS[block];
  b.y += c * b.x;

  vGlow = col > float(GLOW_FIRST_COL) - 0.5 && col < float(GLOW_LAST_COL) + 0.5
    ? 1.0 : 0.0;
  // The two halves of a ship drift out of its cell; and there is room for the
  // corners of a picture that is turned a little, and for a soft edge.
  bool halo = vGlow > 0.5 && uShadow < 0.5;
  float room = max(halo ? uGlowScale : 1.0,
                   (wreck && !whole ? (breaks ? 1.8 : 1.5) : 1.1) + 2.0 / (size * zoom));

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
  vec2 p = (aPos - 0.5) * room;
  vTexel = float(b.x) / max(size * zoom, 1e-3);
  // So small, or a medal: nobody sees it go from one picture to the next.
  bool one = (wreck && !whole) || medal || vTexel > float(TINY);
  // A hull that leans is seen narrower.
  bool ship = !medal && !wreck && c < SHIP_COLS;
  vHeel = ship ? clamp(-mix(aWay.w, aWay.y, uPart) / float(FULL_LEAN), -1.0, 1.0) : 0.0;
  picture(b, way, one, p, vec2(1.0 + 0.14 * abs(vHeel)));
  vHalo = p / uGlowScale * 2.0;
  vWorldPos = at + p * size;
  vec3 clip = uCamera * vec3(vWorldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
