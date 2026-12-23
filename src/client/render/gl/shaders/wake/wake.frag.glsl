#version 300 es
precision highp float;
precision highp usampler2D;

// What a ship leaves on the water: two arms opening from its bow, churned
// foam behind its stern, and the ripples it draws between them. The foam is
// worked out from the place on the water, so that it stays there while the
// ship goes on. Whole pixels on the map's grid, none on land; each comes and
// goes by degrees as the ship moves on: none ever blinks.
uniform usampler2D uTerrainBytes; // bit 7: land
uniform float uPixel; // side of one drawn pixel, tiles
uniform float uTime;  // s

in vec2 vWorld;
flat in vec2 vAt;
flat in vec2 vAxis;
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

// 0 where `v` is well below 0, 1 well above it.
float soft(float v, float by) {
  return clamp(v / by + 0.5, 0.0, 1.0);
}
// `rgb`, for that much of it, over `c`.
vec4 over(vec4 c, vec3 rgb, float a) {
  float all = a + c.a * (1.0 - a);
  return all <= 0.0 ? c : vec4((rgb * a + c.rgb * c.a * (1.0 - a)) / all, all);
}

void main() {
  vec2 cell = floor(vWorld / uPixel);
  vec2 w = (cell + 0.5) * uPixel;
  vec2 q = w - vAt;
  float L = vBody.x, W = vBody.y, power = vBody.z;
  float back = 0.44 * L - dot(q, vAxis);            // from the bow, sternward
  float side = abs(dot(q, vec2(-vAxis.y, vAxis.x))); // from its line
  float reach = L * (0.95 + 1.3 * power);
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
  // The arms are crests in echelon, each a little further out than the last.
  float crest = max(L * 0.24, uPixel * 7.0);
  float at = fract(back / crest + wide * 0.5);
  float arm = W * 0.33 + max(0.0, back - 0.05 * L) * 0.15 + uPixel * 1.8 * at;
  float line = uPixel * (0.5 + 0.6 * left);

  // Ripples across, between the arms.
  float beat = fract(back / max(L * 0.2, uPixel * 5.0) + side * side * 0.012);
  float ripple = 0.4 * soft(0.12 - abs(beat - 0.12), 0.06) * soft(arm - side, uPixel)
    * soft(stern + 0.3 * L, uPixel) * soft(left * 0.95 - 0.1 - fine, 0.12);
  vec4 c = vec4(PALE, ripple);
  // Arms: white near the ship, worn out far behind.
  float crested = soft(line - abs(side - arm), uPixel * 0.6)
    * soft(0.8 - at, 0.16) * soft(at, 0.08) * soft(left * 1.35 - fine, 0.12);
  float fresh = soft(left - 0.62 - (wide - 0.5) * 0.4, 0.1);
  c = over(c, mix(PALE, WHITE, fresh), crested * mix(0.7, 0.92, fresh));
  // Foam churned by its screws.
  float lane = W * (0.3 + 0.16 * far);
  float froth = noise(w * 1.25 + vec2(uTime * 0.5, -uTime * 0.4)) * 0.65 + fine * 0.35;
  float keep = left * 1.25 - 0.12 * side / lane - froth;
  float churned = soft(stern, uPixel) * soft(lane - side, uPixel) * soft(keep, 0.08);
  float thick = soft(keep - 0.26, 0.08);
  c = over(c, mix(PALE, WHITE, thick), churned * mix(0.75, 0.95, thick));
  // It comes and goes with its speed.
  c.a *= min(1.0, power * 6.0);
  if (c.a <= 0.004) discard;
  fragColor = c;
}
