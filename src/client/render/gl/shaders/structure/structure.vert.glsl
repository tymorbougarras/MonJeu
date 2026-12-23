#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

layout(location = 1) in vec4 aInst0; // x, y, ownerID, state (see StructurePass.ts)
layout(location = 2) in vec4 aInst1; // atlasIdx, markedForDeletion (-1: not there yet), level, room (TokenRoom.ts)
layout(location = 3) in vec3 aHang;  // where a pin hangs from (Pins.ts), how many buildings it stands for

uniform mat3  uCamera;

//#token

// SovNation: seen from this far, only my buildings and those of the country
// under the cursor are drawn (0: all of them).
uniform float uWorldZoom;
uniform float uIconFills[ATLAS_COLS];
// What names and troops cover: middle and half size of each box, tiles.
uniform vec4  uCovered[MAX_COVERED];
uniform int   uCoveredCount;

out vec2  vLocalPos;
out vec2  vAtlasUV;
flat out float vOwnerID;
flat out float vState;
flat out float vMarkedForDeletion;
flat out float vAtlasIdx;
flat out float vSize;                // screen pixels across
flat out float vPinned;              // 0 a pip, 1 a pin
flat out float vPresence;            // its opacity
flat out float vWay;                 // where the point of its pin is: 1 down, -1 up
flat out float vStage;               // 1, 2 or 3: how much it has grown (Stages.ts)
flat out float vCount;

// 0..1: how clear of the names a token `size` wide is. One under them would
// blur both.
float clearOfNames(vec2 center, float size) {
  float away = 9.0;
  for (int i = 0; i < uCoveredCount; i++) {
    vec2 d = abs(center - uCovered[i].xy) - uCovered[i].zw;
    away = min(away, max(d.x, d.y) * uZoom / size);
  }
  return smoothstep(0.1, 0.4, away);
}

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
  bool told = (ring != 0 && ring < POWER_CUT) || ring == BURNING || aInst1.y > 0.0 || fract(aInst1.z) > 0.0;
  if (aInst1.y >= 2.0 || ring == OUTAGE || (watched && told)) shown = 1.0;
  if (css < uWorldZoom && !watched) shown = 0.0;
  // Its order was given a moment ago: the sign of the click is still there.
  if (shown < 0.01 || aInst1.y < 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }
  vPinned = tokenPinned(aInst1.z, aInst0.z);
  vec2 center = aInst0.xy + 0.5 + tokenOffset(vSize, vPinned, aHang.xy);
  vec2 onScreen = abs((uCamera * vec3(center, 1.0)).xy);
  if (max(onScreen.x, onScreen.y) < 1.1 && !told && uEvery < 0.5) {
    shown *= clearOfNames(center, vSize);
  }
  if (shown < 0.01) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // The others' are quieter than what I look at.
  vPresence = shown * (watched || uEvery > 0.5 ? 1.0 : mix(0.75, 0.94, smoothstep(1.2, 3.5, css)));
  vWay = aHang.y < 0.0 ? 1.0 : -1.0;

  // SovNation: the quad is a little larger than the shape so the token's
  // side and its cast shadow fit (see the fragment shader), and the point
  // of a pin.
  float pad = vPinned > 0.3 ? 1.0 + 2.0 * PIN_POINT + (aHang.z > 1.5 ? 24.0 : ring != 0 ? 12.0 : 9.0) * uDpr / vSize : 1.36;
  vCount = aHang.z;
  vec2 worldPos = center + (aPos - 0.5) * vSize / uZoom * pad;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vLocalPos = (aPos - 0.5) * pad;

  // The icon fills this share of its token.
  vStage = tokenStage(aInst1.z);
  vec2 cell = 0.5 + vLocalPos / uIconFills[col];
  vAtlasUV = vec2((aInst1.x + cell.x) / float(ATLAS_COLS), cell.y);
}
