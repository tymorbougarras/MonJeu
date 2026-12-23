#version 300 es
precision highp float;
precision highp usampler2D;

// What a ship leaves on the water: two arms opening from its bow, churned
// foam behind its stern, and the ripples it draws between them. The foam is
// worked out from the place on the water, so that it stays there while the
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

void main() {
  vec2 cell = floor(vWorld / uPixel);
  vec2 w = (cell + 0.5) * uPixel;
  float L = vBody.x, W = vBody.y, power = vBody.z;
  // Where that pixel's middle is along the way the ship came.
  vec2 off = (w - vWorld) / vec2(dFdx(vWorld.x), dFdy(vWorld.y));
  vec2 on = vLine + dFdx(vLine) * off.x + dFdy(vLine) * off.y;
  float back = 0.44 * L + on.x; // from the bow, sternward
  float side = abs(on.y);       // from its line
  float reach = L * (1.0 + 2.4 * power);
  float far = back / reach;
  if (far < 0.0 || far > 1.0) discard;

  ivec2 tile = ivec2(floor(w));
  ivec2 size = textureSize(uTerrainBytes, 0);
  if (tile.x < 0 || tile.y < 0 || tile.x >= size.x || tile.y >= size.y) discard;
  if ((texelFetch(uTerrainBytes, tile, 0).r & 128u) != 0u) discard;

  float fine = noise(w * 1.9 + vec2(uTime * 0.25, 0.0));
  float wide = noise(w * 0.55 + vec2(0.0, uTime * 0.3));
  float left = (1.0 - far) * (0.45 + 0.55 * power);  // how much is left of it
  float stern = back - 0.88 * L;

  vec4 c = vec4(0.0);
  // The arms open from its bow: a crest that thins out and breaks up.
  float arm = W * 0.3 + pow(max(0.0, back - 0.03 * L), 0.8) * 0.34;
  float line = uPixel * (0.35 + 0.55 * left);
  float gone = smoothstep(0.55, 1.0, far) * 0.5;
  if (abs(side - arm) < line && fine < left * 1.5 - gone) {
    c = left > 0.6 + (wide - 0.5) * 0.4 ? vec4(WHITE, 0.92) : vec4(PALE, 0.7);
  }
  // Ripples across, between the arms, soon gone.
  float beat = fract(back / max(L * 0.2, uPixel * 5.0) + side * side * 0.012);
  if (side < arm && stern > 0.0 && beat < 0.2 && fine < left * 0.8 - 0.22) {
    c = vec4(PALE, 0.35);
  }
  // The water its screws have churned: a white road that widens, goes pale
  // and breaks up, and lies where the ship went.
  float lane = W * (0.26 + 0.3 * smoothstep(0.0, 0.7, far));
  if (stern > 0.0 && side < lane) {
    float froth = noise(w * 1.25 + vec2(uTime * 0.3, -uTime * 0.2)) * 0.6 + fine * 0.4;
    float edge = side / lane;
    float keep = left * 1.45 - 0.3 * edge * edge;
    if (froth < keep) c = froth < keep - 0.42 ? vec4(WHITE, 0.95) : vec4(PALE, 0.72);
  }
  if (c.a <= 0.0) discard;
  fragColor = c;
}
