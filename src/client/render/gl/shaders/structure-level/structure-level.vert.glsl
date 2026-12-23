#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos;

// Per-instance: worldX, worldY, cursorX, charCode
layout(location = 1) in vec4 aInst;
layout(location = 2) in vec4 aInst1; // atlasIdx, ownerID, level, width of the number

uniform sampler2D uGlyphMetrics;  // CHAR_RANGE x 2, RGBA32F

uniform mat3  uCamera;
layout(location = 3) in vec3 aRoom;  // of its token (TokenRoom.ts), where that hangs from (Pins.ts)

//#token

// Text sizing
uniform float uFontSize;
uniform float uAtlasScaleH;
uniform float uBase;
uniform float uLevelScale;
uniform float uLevelOffsetY;  // extra height above icon, in halfIconSize units

out vec2 vUV;
flat out float vAlive;
flat out float vAtlasIdx;

void main() {
  float cursorX = aInst.z;
  int charCode  = int(aInst.w);

  // Cull when invisible
  // Only those of the country the cursor is on, beside a token that shows.
  float size = tokenSize(int(aInst1.x), aInst1.z, aInst1.y);
  bool otherOwner = uEvery < 0.5 && abs(aInst1.y - uHoverOwner) > 0.5;
  if (size < 11.0 * uDpr || charCode == 0 || otherOwner || tokenShown(size, aRoom.x, aInst1.y) < 0.5) {
    gl_Position = vec4(0.0);
    vUV = vec2(0.0);
    vAlive = 0.0;
    return;
  }
  vAlive = 1.0;
  vAtlasIdx = aInst1.x;

  float halfIconSize = size * 0.5 / uZoom;
  float pinned = tokenPinned(aInst1.z, aInst1.y);

  // As large as its token, but always large enough to be read.
  float levelScale = max(size * 0.5, 9.5 * uDpr) / uZoom * uLevelScale / uFontSize;

  // Glyph metrics from data texture
  vec4 m0 = texelFetch(uGlyphMetrics, ivec2(charCode, 0), 0); // xadvance, xoffset, yoffset, width
  vec4 m1 = texelFetch(uGlyphMetrics, ivec2(charCode, 1), 0); // height, u0, v0, u1

  float glyphW = m0.w;
  float glyphH = m1.x;
  float u0 = m1.y;
  float v0 = m1.z;
  float u1 = m1.w;
  float v1 = v0 + glyphH / uAtlasScaleH;

  // Skip degenerate glyphs
  if (glyphW <= 0.0 || glyphH <= 0.0) {
    gl_Position = vec4(0.0);
    vUV = vec2(0.0);
    vAlive = 0.0;
    return;
  }

  // Over the top edge of a token (uLevelOffsetY raises or lowers it), at the
  // right of a pin, where it hides nothing of the building.
  vec2 center = aInst.xy + 0.5 + tokenOffset(size, pinned, aRoom.yz);
  float baselineY = -uBase * 0.5;
  vec2 over = vec2(0.0, -halfIconSize * (1.0 + uLevelOffsetY) - levelScale * uBase * 0.6);
  vec2 beside = vec2(halfIconSize + levelScale * (uFontSize * 0.45 + aInst1.w * 0.5), 0.0);

  vec2 glyphOrigin = vec2(
    cursorX + m0.y,  // + xoffset
    baselineY + m0.z // + yoffset
  ) * levelScale;

  vec2 glyphSize = vec2(glyphW, glyphH) * levelScale;

  vec2 worldPos = center + mix(over, beside, pinned) + glyphOrigin + aPos * glyphSize;

  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);

  vUV = vec2(mix(u0, u1, aPos.x), mix(v0, v1, aPos.y));
}
