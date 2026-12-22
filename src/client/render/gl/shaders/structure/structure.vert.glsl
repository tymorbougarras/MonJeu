#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

layout(location = 1) in vec4 aInst0; // x, y, ownerID, state (see StructurePass.ts)
layout(location = 2) in vec3 aInst1; // atlasIdx, markedForDeletion, level

uniform mat3  uCamera;

//#token

// SovNation: seen from this far, only my buildings and those of the country
// under the cursor are drawn (0: all of them).
uniform float uWorldZoom;
uniform float uLocalPlayerID;
uniform float uHoverOwner;
uniform float uIconFills[ATLAS_COLS];

out vec2  vLocalPos;
out vec2  vAtlasUV;
flat out float vOwnerID;
flat out float vState;
flat out float vMarkedForDeletion;
flat out float vZoom;
flat out float vAtlasIdx;
flat out float vSize;                // screen pixels across
flat out float vPinned;              // 0 a token, 1 a pin

void main() {
  vOwnerID = aInst0.z;
  vState = aInst0.w;
  vMarkedForDeletion = aInst1.y;
  vZoom = uZoom;
  vAtlasIdx = aInst1.x;

  if (uZoom < uWorldZoom && aInst0.z != uLocalPlayerID && aInst0.z != uHoverOwner) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }

  int col = int(aInst1.x);
  vSize = tokenSize(col, aInst1.z);
  vPinned = tokenPinned();

  // SovNation: the quad is a little larger than the shape so the token's
  // side and its cast shadow fit (see the fragment shader).
  const float PAD = 1.36;
  vec2 center = aInst0.xy + 0.5 + tokenOffset(vSize);
  vec2 worldPos = center + (aPos - 0.5) * vSize / uZoom * PAD;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vLocalPos = (aPos - 0.5) * PAD;

  // The icon fills this share of its token, a little more on a small pin.
  float fill = uIconFills[col] * mix(1.0, 1.12, tokenPinned());
  vec2 cell = 0.5 + (aPos - 0.5) * PAD / fill;
  vAtlasUV = vec2((aInst1.x + cell.x) / float(ATLAS_COLS), cell.y);
}
