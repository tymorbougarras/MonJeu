#version 300 es
precision highp float;

// SovNation: whether a square of SHORE_SQUARE tiles holds any land near water
// (the green of relief.frag.glsl). The coastal ramparts are drawn on those
// squares only (coastal-wall.vert.glsl).

uniform sampler2D uRelief;

out vec4 fragColor;

void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * SHORE_SQUARE;
  ivec2 to = min(from + SHORE_SQUARE, textureSize(uRelief, 0));
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) {
      if (texelFetch(uRelief, ivec2(x, y), 0).g > 0.5) {
        fragColor = vec4(1.0);
        return;
      }
    }
  }
  fragColor = vec4(0.0);
}
