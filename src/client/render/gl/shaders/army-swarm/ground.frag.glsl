#version 300 es
precision highp float;
precision highp usampler2D;

// The ground in view, a texel a pixel of the map: the tracks the soldiers
// leave (r: they fade), how thick the army stands there (g), how hard the
// ground is to walk (b) and whose it is (a: the low bits of the owner).
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform highp usampler2D uTerrain;
uniform vec4 uWindow; // tiles
uniform float uFade;
//#window
//#shade

out vec4 fragColor;

float tracks(ivec2 b) {
  return texelFetch(uGround, b & uRound, 0).r;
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
  float thick = FULL * thickAt(t, owner);
  float old = 0.6 * tracks(b) + 0.1 * (
    tracks(b + ivec2(1, 0)) + tracks(b - ivec2(1, 0)) +
    tracks(b + ivec2(0, 1)) + tracks(b - ivec2(0, 1))
  );
  float now = old * uFade + 0.22 * min(1.0, 2.0 * texelFetch(uCrowd, b, 0).r);
  float high = float(texelFetch(uTerrain, t, 0).r & 31u);
  float hard = smoothstep(14.0, 27.0, high);
  fragColor = vec4(min(1.0, now), thick, hard, float(owner & 255u) / 255.0);
}
