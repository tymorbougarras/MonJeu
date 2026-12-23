#version 300 es
precision highp float;
precision highp usampler2D;

// What a ship leaves on the water: two crests that open from its bow, a little
// foam behind its stern, and the water it has stirred between them. All of it
// is worked out from the place on the water, so that it stays there while the
// ship goes on. Whole pixels on the map's grid; none on land.
uniform usampler2D uTerrainBytes; // bit 7: land
uniform float uPixel; // side of one drawn pixel, tiles
uniform float uTime;  // s

in vec2 vWorld;
in vec2 vLine;
flat in vec3 vBody;
out vec4 fragColor;

const vec3 WHITE = vec3(0.95, 0.98, 1.0);
const vec3 PALE = vec3(0.71, 0.84, 0.93);

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

#include_arms

void main() {
  vec2 cell = floor(vWorld / uPixel);
  vec2 w = (cell + 0.5) * uPixel;
  float L = vBody.x, W = vBody.y, power = vBody.z;
  // Where that pixel's middle is along the way the ship came.
  vec2 off = (w - vWorld) / vec2(dFdx(vWorld.x), dFdy(vWorld.y));
  vec2 on = vLine + dFdx(vLine) * off.x + dFdy(vLine) * off.y;
  float back = 0.44 * L + on.x; // from the bow, sternward
  float side = abs(on.y);       // from its line
  float far = back / (L * (REACH_LEAST + REACH_POWER * power));
  if (far < 0.0 || far > 1.0) discard;

  ivec2 tile = ivec2(floor(w));
  ivec2 size = textureSize(uTerrainBytes, 0);
  if (tile.x < 0 || tile.y < 0 || tile.x >= size.x || tile.y >= size.y) discard;
  if ((texelFetch(uTerrainBytes, tile, 0).r & 128u) != 0u) discard;

  float grain = hash(cell);
  float swell = noise(w * 0.45 + vec2(0.0, uTime * 0.3));
  float left = (1.0 - far) * (0.4 + 0.6 * power); // how much is left of it
  float lengths = back / L;
  float stern = back - 0.88 * L;

  vec4 c = vec4(0.0);
  // The water its screws have stirred: hardly lighter than the sea, and torn.
  float lane = W * (0.3 + 0.22 * lengths);
  if (stern > 0.0 && side < lane) {
    float torn = noise(w * 0.9 + vec2(uTime * 0.25, -uTime * 0.2));
    float edge = side / lane;
    if (torn < left * 1.7 - 0.45 * edge * edge) c = vec4(PALE, 0.1 + 0.22 * left);
    // Foam right behind it.
    float foam = 1.0 - stern / (0.42 * L);
    if (grain * 0.6 + torn * 0.5 < foam * power - 0.35 * edge) c = vec4(WHITE, 0.75);
  }
  // The two sides of it open from the bow. The crest is no ruled line: it
  // swells and thins out, soon goes pale, and ends in scattered dots.
  float arm = armAt(back, L, W) + (swell - 0.5) * W * 0.35 * lengths;
  float crest = max(uPixel * 0.55, W * (0.16 - 0.04 * lengths) * (0.6 + 0.8 * swell));
  if (abs(side - arm) < crest && grain < left * 2.6 - 0.35) {
    float fresh = 1.0 - smoothstep(0.35, 0.95, lengths);
    c = vec4(mix(PALE, WHITE, fresh), left * (0.42 + 0.45 * fresh));
  }
  if (c.a <= 0.03) discard;
  fragColor = c;
}
