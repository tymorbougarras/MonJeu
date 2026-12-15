#version 300 es
precision highp float;

// The map sheet on the globe: the whole map texture (day and night
// already composited, as on the flat map), lit like a ball from the upper
// left, with a glint and a thin atmosphere at the rim.

uniform sampler2D uMap;   // the whole flat map, rendered this frame
uniform float uMorph;
uniform float uEdge;      // share of the map width left out at each edge

in vec2 vUV;
in vec3 vNormal;
out vec4 fragColor;

void main() {
  // Render targets keep row 0 at the bottom: the map's top is v = 1. The
  // first and last rows (dark margin, rounded corners) are kept off, so
  // the poles don't pinch dark. Only once the sheet rolls into a ball: on
  // the flat map those rows are in view, and holding them at the last row
  // kept drew it as vertical stripes along the map's south edge.
  float cap = 0.03 * smoothstep(0.15, 0.6, uMorph);
  float v = clamp(vUV.y, cap, 1.0 - cap);
  // The left and right edges meet at the back meridian. The flat map is
  // drawn with a dark margin at each side: leave it out, so the two sides
  // join without a dark seam from pole to pole.
  float u = uEdge + vUV.x * (1.0 - 2.0 * uEdge);
  vec3 base = texture(uMap, vec2(u, 1.0 - v)).rgb;
  vec3 n = normalize(vNormal);
  float e = uMorph;

  vec3 light = normalize(vec3(-0.45, 0.5, 0.75));
  float lambert = clamp(dot(n, light), 0.0, 1.0);
  vec3 col = base * mix(1.0, 0.5 + 0.7 * lambert, e);
  vec3 h = normalize(light + vec3(0.0, 0.0, 1.0));
  col += pow(clamp(dot(n, h), 0.0, 1.0), 40.0) * 0.16 * e;
  // Atmosphere: a mauve-blue haze at the rim.
  float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
  col = mix(col, vec3(0.62, 0.66, 0.95), rim * 0.55 * e);
  fragColor = vec4(col, 1.0);
}
