#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

// Per-instance attributes
layout(location = 1) in vec3 aInstPos;   // x, y, ownerID
layout(location = 2) in vec3 aInstFlags; // atlasIdx, flags, flickerHash (uint8→float)

uniform mat3  uCamera;
uniform float uShadow; // 1 = shadow pass: offset by the unit's height

uniform float uUnitSize;
uniform float uZoom; // screen pixels per tile
uniform float uHBombGlowScale; // quad enlargement for the hydrogen bomb glow halo

out vec2  vQuadPos;     // quad coords [0,1] — drives the radial glow falloff
out vec2  vCellUV;      // sprite cell coords; the central 1/scale region is the sprite
out vec2  vWorldPos;    // world-space tile coords — drives the train effect's gradient
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;  // 0.0 = normal, 1.0 = flicker, 2.0 = angry
flat out float vHash;   // per-instance hash for flicker phase offset
flat out float vGlow;   // 1.0 if this instance is a hydrogen bomb (draw glow), else 0.0
flat out float vFar;    // 1.0: draw the far-zoom badge (atlas row 1)

void main() {
  float worldX = aInstPos.x;
  float worldY = aInstPos.y;
  vOwnerID = aInstPos.z;

  float atlasCol = aInstFlags.x;
  vFlags = aInstFlags.y;
  vAtlasCol = atlasCol;

  // Per-instance hash so each unit flickers independently. Computed CPU-side
  // from the tick position — hashing worldX/Y here would re-roll the phase
  // every frame for nukes whose position is smoothed per frame.
  vHash = aInstFlags.z * (1.0 / 255.0);

  // Hydrogen bombs render an enlarged quad so there's room for a glow halo
  // around the sprite. All other units keep scale 1 (no behavior change).
  float isHBomb = step(abs(atlasCol - float(HYDROGEN_BOMB_COL)), 0.5);
  vGlow = isHBomb;
  float scale = mix(1.0, uHBombGlowScale, isHBomb);

  // UNIT_SIZE is in world-space tiles: units scale with the map, but never
  // shrink below MIN_UNIT_PX on screen. Small on screen, they switch to
  // their round far-zoom badge so they stay readable.
  float zoom = max(uZoom, 1e-4);
  vFar = step(uUnitSize * zoom, float(FAR_UNIT_PX));
  float size = max(uUnitSize, float(MIN_UNIT_PX) / zoom);
  // SovNation: the aircraft carrier is a much bigger ship.
  float isCarrier = step(abs(atlasCol - float(CARRIER_COL)), 0.5);
  size *= mix(1.0, 1.6, isCarrier * (1.0 - vFar));
  float halfSize = size * 0.5 * scale;

  vec2 center = vec2(worldX + 0.5, worldY + 0.5);
  // Shadow pass: the light is up-left, so shadows fall down-right, further
  // for what flies (planes) and furthest for missiles high in their arc.
  if (uShadow > 0.5) {
    float lift = 0.14;                                   // ships, carriers
    if (atlasCol > float(AIR_FIRST_COL) - 0.5) lift = 0.9;   // planes
    if (atlasCol > float(AIR_LAST_COL) + 0.5) lift = 1.4;    // missiles
    if (atlasCol > float(MISSILE_LAST_COL) + 0.5) lift = 0.08; // army, trains
    center += vec2(0.55, 0.8) * size * lift;
  }
  vec2 worldPos = center + (aPos - 0.5) * halfSize * 2.0;
  vWorldPos = worldPos;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vQuadPos = aPos;

  // Map the enlarged quad back to sprite cell space: the central 1/scale
  // portion is the sprite, anything outside [0,1] is glow-only margin.
  vCellUV = (aPos - 0.5) * scale + 0.5;
}
