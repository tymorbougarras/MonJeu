#version 300 es
precision highp float;

// SovNation coastal battery: the edge of its zone, a faint dashed ring in the
// owner's tone.

uniform vec3 uBattery; // x, y, radius in tiles
uniform vec3 uColor;   // owner's tone

in vec2 vTile;
out vec4 fragColor;

void main() {
  float ring = abs(distance(vTile, uBattery.xy + 0.5) - uBattery.z);
  if (ring >= RING_HALF_WIDTH) discard;
  float ang = atan(vTile.y - uBattery.y, vTile.x - uBattery.x);
  if (fract(ang * uBattery.z / 6.2832 / 3.0) < 0.5) discard;
  fragColor = vec4(mix(uColor, vec3(0.95, 0.9, 0.8), 0.4), 0.45);
}
