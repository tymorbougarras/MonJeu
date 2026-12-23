// The colours armies are painted in (ArmyInk): each country's own hue, as
// light to the eye for all.
uniform sampler2D uInk; // rows: soldiers, the body of the army, its lit side; a of the first: litOn()

vec3 inkOf(uint owner, int row) {
  return texelFetch(uInk, ivec2(int(owner), row), 0).rgb;
}

// How many of its soldiers catch the light.
float litOf(uint owner) {
  return texelFetch(uInk, ivec2(int(owner), 0), 0).a;
}

// `over` laid on `under`, for one blend on screen.
vec4 laid(vec4 under, vec3 rgb, float a) {
  float all = a + under.a * (1.0 - a);
  if (all <= 0.0) return vec4(0.0);
  return vec4((rgb * a + under.rgb * under.a * (1.0 - a)) / all, all);
}
