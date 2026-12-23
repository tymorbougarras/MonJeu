// The body of an army: the mass its soldiers make, a dark matter in its
// country's own hue. It has a clean edge that lives, and thickens by steps,
// each as many times more soldiers as the one before.
uniform sampler2D uDrift;
uniform float uNow; // ticks

// The shapes a resting army takes: hollows that open, slide, part it and
// close again. 0..1, as much ground at each height.
float shapes(vec2 p) {
  float a = texture(uDrift, (p + uNow * vec2(0.031, -0.017)) / 56.0).r;
  float b = texture(uDrift, (p.yx + uNow * vec2(-0.023, 0.027)) / 47.0).g;
  float h = 0.5 * (a + b);
  return h < 0.5 ? 2.0 * h * h : 1.0 - 2.0 * (1.0 - h) * (1.0 - h);
}

// How high the body stands at `p` (0..1): how dark the army is told there,
// `lean` more on the side of the enemy, and the shapes it takes.
float bodyAt(vec2 p, float dark, float lean) {
  if (dark <= 0.0) return 0.0;
  float fine = texture(uDrift, (p.yx + uNow * vec2(0.011, 0.014)) / 13.0).r;
  float loose = 0.26 * (shapes(p) - 0.5) + 0.16 * (fine - 0.5);
  return clamp(dark + lean + loose, 0.004, 1.0);
}

// The step of the body for that height, 0 (none: soldiers one by one) to
// LEVELS.
float levelOf(float high) {
  return clamp(floor((high - float(THIN)) / (1.0 - float(THIN)) * float(LEVELS) + 1.0), 0.0, float(LEVELS));
}

// How much that step of the body covers the land.
float thickOf(float level) {
  return level > 0.0 ? 0.22 + 0.56 * level / float(LEVELS) : 0.0;
}
