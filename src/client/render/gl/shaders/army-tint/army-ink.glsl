// The colours armies are painted in (ArmyInk): each country's own hue, as
// light to the eye for all.
uniform sampler2D uInk; // row 0: soldiers, row 1: the ground in the thick of them

// `dark`: how dark the army makes the land there (0..1); `man`: how much of a
// soldier is seen; `share`: how many of the soldiers called for there are.
vec4 inkOf(uint owner, float dark, float man, float dust, float share) {
  float missing = covered(dark) * (1.0 - share);
  float ground = 1.0 - (1.0 - float(GROUND) * pow(dark, 1.3)) * (1.0 - missing) * (1.0 - dust);
  float soldier = float(SOLDIER) * min(1.0, man);
  float a = soldier + ground * (1.0 - soldier);
  if (a <= 0.0) return vec4(0.0);
  vec3 inks = texelFetch(uInk, ivec2(int(owner), 0), 0).rgb;
  vec3 land = texelFetch(uInk, ivec2(int(owner), 1), 0).rgb;
  return vec4((inks * soldier + land * ground * (1.0 - soldier)) / a, a);
}
