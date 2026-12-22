#version 300 es
precision highp float;

// SovNation coastal battery: the edge of its zone, a line of buoys in the
// owner's tone, in the map's own pixels. Ships are what it fires at: none on
// the land, which has enough to show.

uniform vec3 uBattery;      // x, y, radius in tiles
uniform vec3 uColor;        // owner's tone
uniform sampler2D uTerrain; // alpha = kind and height (ColorUtils.ts)

in vec2 vTile;
out vec4 fragColor;

const float APART = 6.0; // tiles from one buoy to the next
const float TAG_WATER = 32.0;
const float TAG_LAND = 128.0;

void main() {
  vec2 middle = uBattery.xy + 0.5;
  float count = floor(6.2832 * uBattery.z / APART);
  float turn = atan(vTile.y - middle.y, vTile.x - middle.x) / 6.2832;
  float angle = floor(turn * count + 0.5) / count * 6.2832;
  vec2 buoy = middle + uBattery.z * vec2(cos(angle), sin(angle));
  ivec2 d = ivec2(floor(vTile * 2.0)) - ivec2(floor(buoy * 2.0));
  if (abs(d.x) + abs(d.y) > 1) discard;
  ivec2 t = ivec2(floor(buoy));
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  float tag = texelFetch(uTerrain, t, 0).a * 255.0 + 0.5;
  if (tag < TAG_WATER || tag >= TAG_LAND) discard;
  vec3 c = d == ivec2(0, -1) ? vec3(1.0, 0.97, 0.88)
         : d == ivec2(0) ? mix(uColor, vec3(1.0), 0.25)
                         : uColor * 0.55;
  fragColor = vec4(c, 0.85);
}
