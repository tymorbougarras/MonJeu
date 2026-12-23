#version 300 es
precision highp float;
precision highp usampler2D;

// The ground in view, a texel a pixel of the map: the tracks the soldiers
// leave (r: they fade), how high the body of the army stands (g), how
// hard it is to walk (b) and whose it is (a: the low bits of the owner).
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform usampler2D uTiles;
uniform highp usampler2D uTerrain;
uniform sampler2D uFront;
uniform vec4 uWindow; // tiles
uniform float uFade;
uniform float uCell;
//#window
//#standing
//#body

const uint OWNER = uint(OWNER_MASK);
out vec4 fragColor;

float tracks(ivec2 b) {
  return texelFetch(uGround, b & uRound, 0).r;
}

// How dark `owner`'s army makes cell `c`; -1 where the land isn't its own.
float darkIn(ivec2 c, ivec2 size, uint owner) {
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return -1.0;
  uvec4 st = texelFetch(uStanding, c, 0);
  if (st.r == owner) return amount(st.g);
  if (st.b == owner) return amount(st.a);
  ivec2 t = min(ivec2((vec2(c) + 0.5) * uCell), textureSize(uTiles, 0) - 1);
  return (texelFetch(uTiles, t, 0).r & OWNER) == owner ? 0.0 : -1.0;
}

// The same at `p`, between the nearest cells: up to its border and no further,
// nothing of the neighbour's in it.
float darkAt(vec2 p, uint owner) {
  vec2 q = p / uCell - 0.5;
  ivec2 c0 = ivec2(floor(q));
  vec2 f = fract(q);
  ivec2 size = textureSize(uStanding, 0);
  float sum = 0.0;
  float all = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 d = ivec2(k & 1, k >> 1);
    float v = darkIn(c0 + d, size, owner);
    if (v < 0.0) continue;
    float w = (d.x == 1 ? f.x : 1.0 - f.x) * (d.y == 1 ? f.y : 1.0 - f.y);
    sum += w * v;
    all += w;
  }
  return all > 0.0 ? sum / all : 0.0;
}

void main() {
  ivec2 b = ivec2(gl_FragCoord.xy);
  // The one place of the window that wraps round to this texel.
  vec2 from = floor(uWindow.xy / uBlock);
  vec2 round = vec2(uRound + 1);
  vec2 block = from + mod(vec2(b) - from, round);
  vec2 at = (block + 0.5) * uBlock;
  ivec2 t = ivec2(floor(at));
  ivec2 size = textureSize(uTiles, 0);
  fragColor = vec4(0.0);
  if (at.x >= uWindow.z || at.y >= uWindow.w) return;
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner == 0u) return;
  float old = 0.6 * tracks(b) + 0.1 * (
    tracks(b + ivec2(1, 0)) + tracks(b - ivec2(1, 0)) +
    tracks(b + ivec2(0, 1)) + tracks(b - ivec2(0, 1))
  );
  vec3 men = texelFetch(uCrowd, b, 0).rgb;
  float now = mix(min(1.0, 2.0 * (men.r + men.g + men.b)), old, uFade);
  float high = float(texelFetch(uTerrain, t, 0).r & 31u);
  float hard = smoothstep(14.0, 27.0, high);
  // Those who face an enemy press toward the border.
  vec4 front = texelFetch(uFront, b, 0);
  float far = front.a > 0.5 ? length(front.rg * 255.0 - 128.0) * uBlock : 1e3;
  float lean = 0.12 * (1.0 - smoothstep(3.0, 15.0, far)) - 0.04;
  fragColor = vec4(now, bodyAt(at, darkAt(at, owner), lean), hard, float(owner & 255u) / 255.0);
}
