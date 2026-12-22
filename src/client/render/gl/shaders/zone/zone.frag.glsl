#version 300 es
precision highp float;

// Several circles drawn as one shape: the inside barely tinted, brighter
// toward its rim, and a line around it. In whole tiles once a tile is big
// enough to see, like the rest of the map.

const int MAX_CIRCLES = 16;

in vec2 vWorld;

uniform vec3 uCircles[MAX_CIRCLES]; // x, y, radius
uniform int uCount;
uniform vec3 uColor;
uniform float uFill;
uniform float uLine;
uniform float uDashed;  // 1: the line is broken, the zone is shut
uniform float uTilePx;  // screen pixels per tile

out vec4 fragColor;

void main() {
  vec2 p = uTilePx >= 1.5 ? floor(vWorld) + 0.5 : vWorld;
  float d = 1e9;
  for (int i = 0; i < uCount; i++) {
    d = min(d, length(p - uCircles[i].xy) - uCircles[i].z);
  }
  if (d > 0.0) discard;

  // The line: one tile, but never thinner than two pixels.
  float width = max(1.0, 2.0 / uTilePx);
  float line = 1.0 - step(width, -d);
  if (uDashed > 0.5) {
    float dash = max(5.0, 10.0 / uTilePx);
    line *= step(0.5, fract((p.x + p.y) / (2.0 * dash)));
  }

  float rim = max(18.0, 26.0 / uTilePx);
  float glow = 1.0 - clamp(-d / rim, 0.0, 1.0);
  float alpha = uFill * (1.0 + 1.8 * glow * glow);
  // The line stands out on the sea and on land of any colour: light, with a
  // dark edge under it.
  float edge = (1.0 - step(width * 2.0, -d)) * (1.0 - line);
  if (uDashed > 0.5) edge = 0.0;
  alpha = mix(mix(alpha, uLine * 0.45, edge), uLine, line);
  if (alpha < 0.004) discard;
  vec3 color = mix(uColor, uColor * 0.25, edge);
  color = mix(color, mix(uColor, vec3(1.0), 0.35), line);
  fragColor = vec4(color, alpha);
}
