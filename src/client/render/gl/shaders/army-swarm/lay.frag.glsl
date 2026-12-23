#version 300 es
precision highp float;
precision highp usampler2D;

// The armies on screen: the body they make, with its lit side and its shadow,
// and their soldiers over it, dark, a few of them in the light.
uniform usampler2D uTiles;
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform uint uMine;
uniform float uFocus;
uniform float uGrain; // how plain those who stand are seen, against their mass
uniform bool uBody;   // the body too, not only those who walk
//#window
//#body
//#ink
//#dust

in vec2 vTile;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

void main() {
  ivec2 size = textureSize(uTiles, 0);
  ivec2 t = ivec2(floor(vTile));
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  uint owner = texelFetch(uTiles, t, 0).r & OWNER;
  if (owner == 0u) discard;
  if (uBody && dusty(floor(vTile / uBlock) * uBlock)) {
    fragColor = vec4(DUST_LIT, 0.4);
    return;
  }
  ivec2 b = blockOf(vTile);
  vec4 g = texelFetch(uGround, b, 0);
  if (uint(g.a * 255.0 + 0.5) != (owner & 255u)) discard;
  vec4 man = min(vec4(1.0), 2.0 * texelFetch(uCrowd, b, 0));
  float high = uBody ? g.g : 0.0;
  float level = levelOf(high);
  if (high + dot(man, vec4(1.0)) + g.r <= 0.0) discard;

  // The light comes from the upper left.
  vec4 up = texelFetch(uGround, (b - 1) & uRound, 0);
  vec4 low = texelFetch(uGround, (b + 1) & uRound, 0);
  float lit = uBody && up.a == g.a ? level - levelOf(up.g) : 0.0;
  float edge = uBody && low.a == g.a ? level - levelOf(low.g) : 0.0;

  vec3 dark = inkOf(owner, 0);
  vec3 body = inkOf(owner, 1);
  vec3 light = inkOf(owner, 2);
  float thick = thickOf(level);
  vec4 c = vec4(body, thick);
  // The dust behind those that walk.
  c = laid(c, body, float(DUST) * g.r * (1.0 - thick));
  if (lit > 0.0) c = laid(c, light, 0.22 * thick);
  else if (edge > 0.0) c = laid(c, dark, 0.4 * thick);
  // Too small to be told apart, they darken it all together.
  c = laid(c, dark, float(SOLDIER) * float(COVER) * pow(high, float(COVER_BEND)) * (1.0 - uGrain));
  float far = mix(0.7, 1.0, uGrain);
  c = laid(c, dark, float(SOLDIER) * max(man.b * far, man.r * uGrain));
  // Off the body only a dark land has soldiers in the light: there it tells them from the ground.
  float shine = level > 0.0 ? 0.85 : 0.85 * smoothstep(0.2, 0.4, litOf(owner));
  c = laid(c, mix(dark, light, shine), float(SOLDIER) * max(man.a * far, man.g * uGrain));
  if (c.a <= 0.0) discard;
  if (owner == uMine && uMine != 0u) {
    // Champagne light over my army for a moment after H.
    fragColor = vec4(mix(c.rgb, vec3(0.95, 0.86, 0.62), 0.7 * uFocus), c.a);
    return;
  }
  fragColor = vec4(c.rgb, c.a * (1.0 - 0.5 * uFocus));
}
