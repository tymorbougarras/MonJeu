// Where what moves is between two ticks (units/Glide.ts): from the place and
// the speed it showed at when the tick came, to those it ends the tick at.
uniform vec4 uGlide;  // the weights of: from, its speed; to, its speed
uniform float uPart;  // how much of the tick has been drawn, 0..1

/** `from`, `to`: x, y, and how much of them a tick. */
vec2 glided(vec4 from, vec4 to) {
  return from.xy * uGlide.x + from.zw * uGlide.y
       + to.xy * uGlide.z + to.zw * uGlide.w;
}

/** `s`: to, its speed, from, its speed. */
float glided(vec4 s) {
  return dot(s, vec4(uGlide.zw, uGlide.xy));
}
