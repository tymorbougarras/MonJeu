// How big the token of a building is on the screen, and where it lies: read
// by the token itself and by the level written on it.

uniform float uZoom;
uniform float uIconSize;
uniform float uDotsThreshold;
uniform float uDotScale;
uniform float uScaleFactor;
uniform float uPinScale;
uniform vec2  uPinZooms;             // where a token begins to become a pin, and is one
uniform float uTokenScales[ATLAS_COLS];

// Tiles from a building's own tile to the foot of its picture (Plan.ts).
const float TOKEN_FOOT = 1.7;

// 0: a token over its building; 1: a pin at its foot, out of the picture's way.
float tokenPinned() {
  return smoothstep(uPinZooms.x, uPinZooms.y, uZoom);
}

// Screen pixels across. A great city's is larger than a village's.
float tokenSize(int col, float level) {
  float grown = 1.0 + (col == 0 ? 0.4 : 0.2) * (1.0 - 1.0 / (1.0 + max(level - 1.0, 0.0) * 0.22));
  float scale = uTokenScales[col] * grown;
  if (uZoom <= uDotsThreshold) return uIconSize * uDotScale * scale;
  float size = uIconSize * min(1.0, uZoom / uScaleFactor) * scale;
  float pin = uIconSize * uPinScale * mix(1.0, scale, 0.5) * (1.0 + 0.3 * smoothstep(8.0, 16.0, uZoom));
  return mix(size, pin, tokenPinned());
}

// Tiles from the middle of the building's tile to the middle of its token.
vec2 tokenOffset(float size) {
  return vec2(0.0, tokenPinned() * (TOKEN_FOOT + (size * 0.5 + 1.0) / uZoom));
}
