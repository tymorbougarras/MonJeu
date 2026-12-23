#version 300 es
precision highp float;
precision highp usampler2D;

// Each cell for the soldiers: the way its troops walk (owner A in rg, B in
// ba; cells a step of the field, 4096 for one), from what pushes them.
uniform usampler2D uField;
uniform highp usampler2D uPush;

layout(location = 0) out ivec4 ways;

// Cells a step at most.
const float FASTEST = 4.0;

float pushAt(ivec2 c, ivec2 size, uint owner, float here) {
  c = clamp(c, ivec2(0), size - 1);
  uvec4 v = texelFetch(uField, c, 0);
  uvec2 p = texelFetch(uPush, c, 0).rg;
  if (v.r == owner) return uintBitsToFloat(p.x);
  if (v.b == owner) return uintBitsToFloat(p.y);
  return here;
}

vec2 wayOf(uint owner, float here, ivec2 c, ivec2 size) {
  if (owner == 0u) return vec2(0.0);
  vec2 v = 0.5 * vec2(
    pushAt(c - ivec2(1, 0), size, owner, here) - pushAt(c + ivec2(1, 0), size, owner, here),
    pushAt(c - ivec2(0, 1), size, owner, here) - pushAt(c + ivec2(0, 1), size, owner, here)
  );
  float fast = length(v);
  return fast > FASTEST ? v * (FASTEST / fast) : v;
}

void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  ivec2 size = textureSize(uField, 0);
  uvec4 v = texelFetch(uField, c, 0);
  uvec2 p = texelFetch(uPush, c, 0).rg;
  ways = ivec4(4096.0 * vec4(
    wayOf(v.r, uintBitsToFloat(p.x), c, size),
    wayOf(v.b, uintBitsToFloat(p.y), c, size)
  ));
}
