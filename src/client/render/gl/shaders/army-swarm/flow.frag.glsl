#version 300 es
precision highp float;
precision highp usampler2D;

// How the armies walk, worked out from what changed: the engine tells how many
// stand in each cell at each of its steps, never which way they went. Troops
// that left a cell went to where others appeared, over the army's own ground:
//   div(troops * grad(push)) = what each cell gained
// solved a little at each step (Jacobi), from where the last one left it. The
// more stand there, the easier it goes: a column keeps to its way, and what
// has no troops carries none.
uniform usampler2D uField;
uniform highp usampler2D uPush; // RG32UI: the push of both owners, floats

layout(location = 0) out uvec2 push;

const ivec2 NEXT[4] = ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1));
// How far a push is felt: cells in one land with no way between them.
const float LEAK = 0.012;

vec2 troops(uint pn) {
  return vec2(float(pn >> 8u), float(pn & 255u)) / 255.0;
}

float solve(uint owner, uint pn, ivec2 c, ivec2 size) {
  if (owner == 0u) return 0.0;
  vec2 here = troops(pn);
  float mass = 0.5 * (here.x + here.y);
  float gained = here.y - here.x;
  float sum = 0.0;
  float ways = LEAK;
  for (int k = 0; k < 4; k++) {
    ivec2 n = clamp(c + NEXT[k], ivec2(0), size - 1);
    uvec4 v = texelFetch(uField, n, 0);
    bool a = v.r == owner;
    if (!a && v.b != owner) continue;
    vec2 there = troops(a ? v.g : v.a);
    float way = 0.5 * (mass + 0.5 * (there.x + there.y));
    uvec2 p = texelFetch(uPush, n, 0).rg;
    sum += way * uintBitsToFloat(a ? p.x : p.y);
    ways += way;
  }
  return clamp((sum - gained) / ways, -1e4, 1e4);
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(uField, 0);
  uvec4 v = texelFetch(uField, c, 0);
  push = floatBitsToUint(vec2(solve(v.r, v.g, c, size), solve(v.b, v.a, c, size)));
}
