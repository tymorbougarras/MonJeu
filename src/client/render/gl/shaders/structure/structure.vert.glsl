#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

layout(location = 1) in vec4 aInst0; // x, y, ownerID, state (see StructurePass.ts)
layout(location = 2) in vec4 aInst1; // atlasIdx, markedForDeletion, level, room (TokenRoom.ts)

uniform mat3  uCamera;

//#token

// SovNation: seen from this far, only my buildings and those of the country
// under the cursor are drawn (0: all of them).
uniform float uWorldZoom;
uniform float uIconFills[ATLAS_COLS];
uniform float uPlates;               // 1: every pin keeps its piece

out vec2  vLocalPos;
out vec2  vAtlasUV;
flat out float vOwnerID;
flat out float vState;
flat out float vMarkedForDeletion;
flat out float vAtlasIdx;
flat out float vSize;                // screen pixels across
flat out float vPinned;              // 0 a pip, 1 a pin
flat out float vPresence;            // its opacity
flat out float vBare;                // 1: a pin that is its icon alone

void main() {
  vOwnerID = aInst0.z;
  vState = aInst0.w;
  vMarkedForDeletion = aInst1.y;
  vAtlasIdx = aInst1.x;

  int col = int(aInst1.x);
  vSize = tokenSize(col, aInst1.z, aInst0.z);
  float css = uZoom / uDpr;
  bool watched = tokenLookedAt(aInst0.z);
  float shown = tokenShown(vSize, aInst1.w, aInst0.z);
  // What is happening to it now is told whatever stands beside it: taken or
  // switched off, anybody's; its other rings, mine only.
  int ring = int(aInst0.w);
  bool told = (ring != 0 && ring < POWER_CUT) || aInst1.y > 0.0 || fract(aInst1.z) > 0.0;
  if (aInst1.y >= 2.0 || ring == OUTAGE || (watched && told)) shown = 1.0;
  if (css < uWorldZoom && !watched) shown = 0.0;
  if (shown < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }
  // The others' are quieter than what I look at.
  vPresence = shown * (watched || uEvery > 0.5 ? 1.0 : mix(0.75, 0.94, smoothstep(1.2, 3.5, css)));
  vPinned = tokenPinned(aInst1.z, aInst0.z);
  // A pin needs no piece under its icon, unless something happens to it.
  bool bare = uPlates < 0.5 && ring <= BUILDING && aInst1.y < 0.5;
  vBare = bare ? vPinned : 0.0;

  // SovNation: the quad is a little larger than the shape so the token's
  // side and its cast shadow fit (see the fragment shader).
  const float PAD = 1.36;
  vec2 center = aInst0.xy + 0.5 + tokenOffset(vSize, vPinned);
  vec2 worldPos = center + (aPos - 0.5) * vSize / uZoom * PAD;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vLocalPos = (aPos - 0.5) * PAD;

  // The icon fills this share of its token, more on a small pin and all of it
  // when alone (its cell in the atlas has an empty edge).
  float fill = uIconFills[col] * mix(1.0, bare ? 1.75 : 1.3, vPinned);
  vec2 cell = 0.5 + (aPos - 0.5) * PAD / fill;
  vAtlasUV = vec2((aInst1.x + cell.x) / float(ATLAS_COLS), cell.y);
}
