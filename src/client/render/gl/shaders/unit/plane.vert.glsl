#version 300 es
precision highp float;

// A plane seen from near (PlanePass.ts): the same as unit.vert.glsl, with how
// high it is and how far it leans, and pictures of it leaning
// (plane_atlas.py). It shares the fragment shader of the other units.

layout(location = 0) in vec2 aPos;

// Per-instance attributes, as those of unit.vert.glsl.
layout(location = 1) in vec4 aTo;
layout(location = 2) in vec4 aFrom;
layout(location = 3) in vec4 aWay;
layout(location = 4) in vec4 aBank;   // -1..1: to, its speed, from, its speed
layout(location = 5) in vec4 aHeight; // 0 on the ground, 1 up there
layout(location = 6) in vec4 aOwner;  // ownerID; how much of it is there, as the tick comes and at its end; which plane + a number of its own, 0..1

uniform mat3  uCamera;
uniform float uShadow;   // 1 = shadow pass: offset by the plane's height
uniform float uUnitSize; // tiles
uniform float uZoom;     // screen pixels per tile
uniform float uDpr;      // screen pixels per CSS pixel
uniform int   uPassing;  // 0: planes that only pass, those of trade, are left out

// Per plane: size (x uUnitSize), least size (CSS pixels), height above the
// ground when it flies.
uniform vec3 uLook[PLANES];

#include_glide
#include_pictures

out vec2 vHalo;
out vec2 vWorldPos;
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;
flat out float vHash;
flat out float vGlow;
flat out float vGone;
flat out float vWear;
flat out float vScars;
flat out float vLean; // how much of the pictures of its next lean shows, 0..1

// Side of a cell and top-left corner, for each size of picture.
const ivec3 BLOCKS[3] = ivec3[3](
  ivec3(64, 0, 0),
  ivec3(32, PLANES * LEANS * 64, 0),
  ivec3(16, PLANES * LEANS * 64, HEADINGS * 32)
);
// Radians it was photographed leaning by, one way and the other.
const float ANGLES[LEANS] = float[LEANS](-0.80285, -0.41888, 0.0, 0.41888, 0.80285);

void main() {
  int plane = int(aOwner.w);
  if (uPassing == 0 && plane == 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // off screen
    return;
  }
  vec3 look = uLook[plane];
  vAtlasCol = float(plane);
  vOwnerID = aOwner.x;
  vGone = 1.0 - clamp(mix(aOwner.y, aOwner.z, uPart), 0.0, 1.0);
  vFlags = 0.0;
  vHash = fract(aOwner.w);
  vGlow = 0.0;
  vWear = 0.0;
  vScars = 0.0;
  vHalo = vec2(2.0);

  vec2 at = glided(aFrom, aTo) + 0.5;
  float way = glided(aWay);
  float bank = clamp(glided(aBank), -1.0, 1.0);
  float height = clamp(glided(aHeight), 0.0, 1.0);

  // Smaller on the ground than up there, nearer to who looks.
  float zoom = max(uZoom, 1e-4);
  float most = max(uUnitSize * look.x, look.y * uDpr / zoom);
  float size = max(uUnitSize * look.x * mix(ON_GROUND, 1.0, height),
                   look.y * uDpr / zoom);

  // The largest picture the screen has room for (SHARP) when it is up there:
  // the same one all the way down.
  float px = most * zoom;
  int block = px >= 64.0 * SHARP ? 0 : px >= 32.0 * SHARP ? 1 : 2;
  ivec3 b = BLOCKS[block];
  // Between two of the ways it was photographed leaning: as wide as it is at
  // its own angle on both.
  float exact = (bank + 1.0) * 0.5 * float(LEANS - 1);
  int lean = clamp(int(exact), 0, LEANS - 2);
  float past = exact - float(lean);
  vLean = smoothstep(0.2, 0.8, past);
  float seen = cos(mix(ANGLES[lean], ANGLES[lean + 1], past));
  vec2 wide = vec2(cos(ANGLES[lean]), cos(ANGLES[lean + 1])) / seen;
  b.y += (plane * LEANS + lean) * b.x;

  // The light is up-left: the higher it flies, the further down-right its
  // shadow is, and it runs along under it.
  if (uShadow > 0.5) {
    at += vec2(0.55, 0.68) * uUnitSize * look.x * mix(0.05, look.z, height);
  }
  vec2 p = (aPos - 0.5) * (1.1 + 2.0 / (size * zoom));
  picture(b, way, false, p, wide);
  vTexel = vSide / max(size * zoom, 1e-3);
  vWorldPos = at + p * size;
  vec3 clip = uCamera * vec3(vWorldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
