// The dust troops raise where they land: rings that run out from there.
uniform float uSpeck;       // side of a pixel of dust, in tiles
uniform vec4 uRings[RINGS]; // x, y, radius (tiles), strength
uniform int uRingCount;

const vec3 DUST_LIT = vec3(0.86, 0.8, 0.68);

float bayer4(ivec2 p) {
  int x = p.x & 3;
  int y = p.y & 3;
  int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  return (float(m[y * 4 + x]) + 0.5) / 16.0;
}

// Whether there is some at tile `t`.
bool dusty(vec2 t) {
  if (uRingCount == 0) return false;
  vec2 speck = floor(t / uSpeck);
  vec2 p = (speck + 0.5) * uSpeck;
  float light = 0.0;
  for (int i = 0; i < uRingCount; i++) {
    vec4 r = uRings[i];
    float d = abs(distance(p, r.xy) - r.z);
    float w = max(1.5 * uSpeck, r.z * 0.16);
    light = max(light, r.w * (1.0 - smoothstep(0.0, w, d)));
  }
  return 0.7 * light > bayer4(ivec2(speck));
}
