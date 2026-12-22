#version 300 es
precision highp float;

// How far something reaches, in the map's own pixels: a plain stroke with ink
// on both sides, and a light weave inside.

in vec2 vWorld;

uniform vec2 uCenter;
uniform float uRadius;
uniform vec3 uColor;

out vec4 fragColor;

void main() {
  // Pixels of half a tile, doubled until they show.
  float px = 0.5;
  float tile = fwidth(vWorld.x);
  for (int i = 0; i < 7 && px < tile * 2.2; i++) px *= 2.0;
  vec2 cell = floor(vWorld / px);
  float edge = (length((cell + 0.5) * px - uCenter - 0.5) - uRadius) / px;

  if (edge > 1.0) discard;
  if (edge > -1.0) {
    fragColor = vec4(uColor, 0.9);
  } else if (edge > -2.0) {
    fragColor = vec4(uColor * 0.2, 0.5);
  } else {
    float weave = mod(cell.x + cell.y, 2.0);
    // Denser near the edge, so that the reach shows even over busy land.
    float near = smoothstep(-14.0, -2.0, edge);
    fragColor = vec4(uColor, mix(0.1, 0.2, weave) + 0.14 * near * weave);
  }
}
