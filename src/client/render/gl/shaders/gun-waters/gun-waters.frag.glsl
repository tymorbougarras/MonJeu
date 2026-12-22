#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation: the water under the guns of a coastal battery: buoys moored along
// its outer edge, far apart, and the water behind them a shade warmer. Dull
// for as long as it is no concern of the player's, it wakes round their ships.
// In the map's own pixels, lit from the up-left.

uniform usampler2D uTiles; // a byte a tile (frame/derive/GunWaters.ts)
uniform float uPixel;      // side of a drawn pixel, tiles
uniform float uTilePx;     // device pixels a tile
uniform float uTime;       // seconds of the game
uniform float uAsked;      // 1: someone asks for it, all of it comes forward
uniform vec2 uShips[SHIPS]; // where the player's ships are, tiles
uniform int uShipCount;

in vec2 vTile;
flat in ivec2 vShift;
flat in float vCome;
out vec4 fragColor;

const vec3 HOSTILE = vec3(0.761, 0.227, 0.169); // #c23a2b
const vec3 DULL = vec3(0.42, 0.137, 0.22);      // #6b2338
const vec3 WARM = vec3(0.478, 0.114, 0.2);      // #7a1d33
const vec3 MINE = vec3(0.843, 0.706, 0.416);    // #d7b46a
const vec3 LIT = vec3(1.0, 0.98, 0.94);         // #fffaf0

// It wakes this near a ship, and is awake that near.
const float FAR = 46.0;
const float NEAR = 30.0;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float awake(vec2 t) {
  if (uAsked > 0.5) return 1.0;
  float nearest = FAR;
  for (int i = 0; i < uShipCount; i++) {
    nearest = min(nearest, distance(t, uShips[i]));
  }
  // By steps, like everything on the map.
  return ceil(clamp((FAR - nearest) / (FAR - NEAR), 0.0, 1.0) * 4.0) / 4.0;
}

void main() {
  vec2 cell = floor(vTile / uPixel);
  ivec2 t = ivec2(floor(vTile));
  uint tile = texelFetch(uTiles, t + vShift, 0).r;
  if (tile == 0u) discard;
  uint ring = tile & uint(GUN_RING);
  bool hostile = ((tile >> uint(GUN_SIDE_SHIFT)) & 3u) == 1u;
  float wake = awake(vec2(t) + 0.5);

  vec4 c;
  if (ring == uint(GUN_SHORE)) {
    // The shore it defends.
    c = vec4(mix(hostile ? HOSTILE : MINE, LIT, 0.25), 0.85);
  } else {
    // The water: one drawn pixel in two, thinner toward the edge.
    bool dot_ = mod(cell.x + cell.y, 2.0) < 0.5;
    float depth = 1.0 - (float(ring) - 1.0) / 5.0;
    float a = (dot_ ? 0.16 : 0.05) + 0.1 * depth;
    c = vec4(hostile ? WARM : MINE,
             a * mix(0.55, 1.0, wake) + 0.12 * uAsked);
    bool close_ = uTilePx >= 3.0 || uAsked > 0.5;
    if ((tile & uint(GUN_BUOY)) != 0u && close_) {
      vec3 body = hostile ? mix(DULL, HOSTILE, wake)
                          : MINE * mix(0.62, 1.0, wake);
      if (uPixel < 1.0) {
        // Rounded by the light: up-left lit, down-right in shade.
        vec2 in_ = fract(vTile);
        float bob = step(0.5, fract(uTime * 0.35 + hash(vec2(t))));
        if (in_.x < 0.5 && in_.y < 0.5) {
          body = mix(body, LIT, (0.35 + 0.2 * bob) * mix(0.5, 1.0, wake));
        }
        if (in_.x >= 0.5 && in_.y >= 0.5) body *= 0.62;
      }
      c = vec4(body, mix(0.6, 0.95, wake));
    } else if ((tile & uint(GUN_EDGE)) != 0u && close_) {
      // The rope between them.
      c = vec4(hostile ? DULL : MINE * 0.7, mix(0.12, 0.42, wake));
    }
  }
  c.a *= vCome;
  if (c.a < 0.004) discard;
  fragColor = c;
}
