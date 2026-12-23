// How big the token of a building is on the screen, where it lies and whether
// there is room for it: read by the token itself and by the level written
// beside it. Sizes and zooms are in CSS pixels.
//
// A late game has over a thousand buildings: the map comes first. From afar a
// building is a pip of its country's dark shade; nearer, a small pin
// beside its picture: its icon, sooner for my own. No two of them ever
// overlap: the one that matters less waits until the map is close enough for
// both.
//
// `level` is that of the building, plus how new it is (0 to just under 1): one
// I have just placed stands out from any distance, then steps back.

uniform float uZoom;                 // screen pixels a tile
uniform float uDpr;                  // screen pixels a CSS pixel
uniform float uIconSize;
uniform float uPipScale;
uniform float uPinScale;
uniform vec2  uPinZooms;             // where a pip begins to become a pin, and is one
uniform float uPinMine;              // the same for mine, as a share of these zooms
uniform float uQuiet;                // empty space kept round other countries' pips
uniform float uTokenScales[ATLAS_COLS];
uniform float uLocalPlayerID;
uniform float uHoverOwner;           // whose land the cursor is on (0: nobody's)
uniform float uEvery;                // 1: all of them, room or not

// 0: a pip over its building; 1: a pin beside it, out of the picture's way.
float tokenPinned(float level, float owner) {
  float sooner = abs(owner - uLocalPlayerID) < 0.5 ? uPinMine : 1.0;
  float near = smoothstep(uPinZooms.x, uPinZooms.y, uZoom / uDpr / sooner);
  return max(near, smoothstep(0.0, 0.25, fract(level)));
}

// Mine, or of the country the cursor is on.
bool tokenLookedAt(float owner) {
  return abs(owner - uLocalPlayerID) < 0.5 || (uHoverOwner > 0.5 && abs(owner - uHoverOwner) < 0.5);
}

// 1, 2 or 3: how much the building has grown (Stages.ts).
float tokenStage(float level) {
  return level < STAGE_2 ? 1.0 : level < STAGE_3 ? 2.0 : 3.0;
}

// Screen pixels across. A great city's is larger than a village's.
float tokenSize(int col, float level, float owner) {
  float grown = 1.0 + (col == 0 ? 0.3 : 0.15) * (1.0 - 1.0 / (1.0 + max(floor(level) - 1.0, 0.0) * 0.22));
  grown *= 1.0 + 0.5 * fract(level);
  float pin = uPinScale * mix(1.0, uTokenScales[col], 0.6) * (1.0 + 0.3 * smoothstep(8.0, 16.0, uZoom / uDpr));
  float pip = uPipScale * uTokenScales[col] * (0.75 + 0.25 * tokenStage(level));
  return uIconSize * uDpr * grown * mix(pip, pin, tokenPinned(level, owner));
}

// 0..1: whether it shows, `room` tiles away from the nearest that matters more.
float tokenShown(float size, float room, float owner) {
  if (uEvery > 0.5) return 1.0;
  float quiet = tokenLookedAt(owner) ? 1.0 : mix(uQuiet, 3.0, smoothstep(1.2, 4.0, uZoom / uDpr));
  return smoothstep(0.94, 1.06, room * uZoom / (size + quiet * uDpr));
}

// Tiles from the middle of the building's tile to the middle of its token. The
// point of a pin touches `hang` (Pins.ts): its head is under it, or above.
vec2 tokenOffset(float size, float pinned, vec2 hang) {
  float way = hang.y < 0.0 ? -1.0 : 1.0;
  return pinned * vec2(hang.x, hang.y + way * size * (0.5 + PIN_POINT) / uZoom);
}
