#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation troop density: troops are darker pixels on their owner's land.
// The denser a spot, the more of its pixels turn dark and the darker they
// get, so a glance tells where a country is strong and where it is thin.
// Each blob is a soft gaussian of troops (an army, or the unassigned troops
// around a city, farm or capital); overlapping blobs darken further.

uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform float uTime;       // seconds

in vec2 vTile;
flat in vec4 vBlob;  // x, y, radius, strength
flat in uint vOwner;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  if ((texelFetch(uTiles, t, 0).r & OWNER) != vOwner) discard;

  vec2 c = vBlob.xy + 0.5;
  float r = max(vBlob.z, 1.0);
  vec2 cell = vec2(t) + 0.5;
  float d2 = dot(cell - c, cell - c) / (r * r);
  float f = vBlob.w * exp(-2.2 * d2);
  if (f < 0.015) discard;

  // A pixel turns dark when its own threshold falls under the density. The
  // thresholds drift slowly, so the mass seems to breathe, never flicker.
  float h = hash(cell);
  float drift = 0.06 * sin(uTime * 0.7 + h * 6.2831);
  float dark = step(h + drift, f * 0.95);
  float a = dark * (0.16 + 0.44 * f) + 0.08 * f;
  fragColor = vec4(0.06, 0.03, 0.09, a);
}
