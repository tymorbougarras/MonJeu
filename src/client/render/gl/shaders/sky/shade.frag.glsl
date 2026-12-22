#version 300 es
precision highp float;

// The shade a cloud throws on the map: a light, bluish veil in a few steps.
// Never a darker patch of a country's colour: that is its army.

#include_cloud

out vec4 fragColor;

void main() {
  ivec2 q = ivec2(floor(vAt / uPixel));
  float thick = thickAt((vec2(q) + 0.5) * uPixel);
  if (thick <= 0.0) discard;
  int kind = int(vLook.z + 0.5);
  float steps = kind == STORM ? 4.0 : kind == FAIR ? 2.0 : 3.0;
  float level = floor(min(thick * 1.3, 1.0) * steps + sieve(q)) / steps;
  if (level <= 0.0) discard;
  vec3 c = vec3(0.34, 0.39, 0.44);
  float most = 0.13;
  if (kind == RAIN) most = 0.24;
  else if (kind == STORM) { c = vec3(0.29, 0.34, 0.41); most = 0.38; }
  else if (kind == SNOW) { c = vec3(0.80, 0.86, 0.94); most = 0.2; }
  // At night there is no sun to hide: only what falls still veils the land.
  if (kind == FAIR) most *= vDay;
  c *= mix(0.5, 1.0, vDay);
  fragColor = vec4(c, level * most);
}
