#version 300 es
precision highp float;

// A plane seen from near (PlanePass.ts): the same as unit.vert.glsl, with how
// high it is and how far it leans, and pictures of it leaning
// (plane_atlas.py). It shares the fragment shader of the other units.

layout(location = 0) in vec2 aPos;

// Per-instance attributes
layout(location = 1) in vec3 aInstPos;  // x, y, ownerID
layout(location = 2) in vec2 aInstLast; // x, y a tick ago
layout(location = 3) in vec4 aInstWay;  // which plane, how much of it is there, heading, heading a tick ago (uint8→float)
layout(location = 4) in vec4 aInstAir;  // lean, a tick ago (128: none), height, a tick ago (uint8→float)

uniform mat3  uCamera;
uniform float uShadow;   // 1 = shadow pass: offset by the plane's height
uniform float uAlong;    // how far into the current tick, 1 at its end (TickClock.ts)
uniform float uUnitSize; // tiles
uniform float uZoom;     // screen pixels per tile
uniform float uDpr;      // screen pixels per CSS pixel

// Per plane: size (x uUnitSize), least size (CSS pixels), height above the
// ground when it flies.
uniform vec3 uLook[PLANES];

out vec2 vQuadPos;
out vec2 vCellUV;
out vec2 vWorldPos;
flat out ivec2 vCell;
flat out float vSide;
flat out float vAtlasCol;
flat out float vOwnerID;
flat out float vFlags;
flat out float vHash;
flat out float vGlow;
flat out float vGone;
flat out vec2 vAxis;
flat out float vWear;
flat out float vScars;

// Side of a cell and top-left corner, for each size of picture.
const ivec3 BLOCKS[3] = ivec3[3](
  ivec3(64, 0, 0),
  ivec3(32, PLANES * LEANS * 64, 0),
  ivec3(16, PLANES * LEANS * 64, HEADINGS * 32)
);

void main() {
  int plane = int(aInstWay.x + 0.5);
  vec3 look = uLook[plane];
  vAtlasCol = aInstWay.x;
  vOwnerID = aInstPos.z;
  vGone = 1.0 - aInstWay.y / 255.0;
  vFlags = vGone > 0.0 ? float(FLAG_COMES) : 0.0;
  vHash = aInstWay.z / 256.0;
  vGlow = 0.0;
  vWear = 0.0;
  vScars = 0.0;

  vec2 at = mix(aInstLast, aInstPos.xy, uAlong) + 0.5;
  float swing = mod(aInstWay.z - aInstWay.w + 128.0, 256.0) - 128.0;
  float way = aInstWay.z - swing * (1.0 - uAlong) + 256.0;
  float turn = way / 256.0 * 6.2831853;
  vAxis = vec2(cos(turn), sin(turn));
  float bank = (mix(aInstAir.y, aInstAir.x, uAlong) - 128.0) / 127.0;
  float height = clamp(mix(aInstAir.w, aInstAir.z, uAlong) / 255.0, 0.0, 1.0);

  // Smaller on the ground than up there, nearer to who looks.
  float zoom = max(uZoom, 1e-4);
  float size = max(uUnitSize * look.x * mix(ON_GROUND, 1.0, height),
                   look.y * uDpr / zoom);

  // The largest picture that still has a screen pixel for each of its own.
  float px = size * zoom;
  int block = px >= 64.0 * 1.15 ? 0 : px >= 32.0 * 1.1 ? 1 : 2;
  ivec3 b = BLOCKS[block];
  // The nearest of the ways it was photographed leaning, and heading.
  int half_ = (LEANS - 1) / 2;
  int lean = clamp(int(floor(bank * float(half_) + 0.5)) + half_, 0, LEANS - 1);
  float exact = way * float(HEADINGS) / 256.0;
  float nearest = floor(exact + 0.5);
  int row = int(nearest) % HEADINGS;
  float rest = (exact - nearest) / float(HEADINGS) * 6.2831853;
  mat2 turned = mat2(cos(rest), sin(rest), -sin(rest), cos(rest));
  vCell = b.yz + ivec2(plane * LEANS + lean, row) * b.x;
  vSide = float(b.x);

  // The light is up-left: the higher it flies, the further down-right its
  // shadow is, and it runs along under it.
  if (uShadow > 0.5) {
    at += vec2(0.55, 0.68) * uUnitSize * look.x * mix(0.05, look.z, height);
  }
  vec2 worldPos = at + turned * (aPos - 0.5) * size;
  vWorldPos = worldPos;
  vec3 clip = uCamera * vec3(worldPos, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  vQuadPos = aPos;
  vCellUV = aPos;
}
