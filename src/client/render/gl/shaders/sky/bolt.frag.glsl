#version 300 es
precision highp float;

// Premultiplied. White for an instant, then out in two steps of blue. The cloud
// round it is lit as long, in a few steps, never the whole screen.

#include_ramp

uniform sampler2D uBolts;   // CloudShapes.ts, one bolt beside the other
uniform float uPixel;
uniform float uReach;

in vec2 vAt;
flat in vec4 vBolt;
out vec4 fragColor;

#include_sieve

float boltAt(ivec2 p) {
  int x = vBolt.w > 0.5 ? -p.x : p.x;
  ivec2 t = ivec2(x + BOLT_W / 2, p.y + BOLT_H - 1);
  if (t.x < 0 || t.y < 0 || t.x >= BOLT_W || t.y >= BOLT_H) return 0.0;
  return texelFetch(uBolts, t + ivec2(int(vBolt.z + 0.5) * BOLT_W, 0), 0).r;
}

void main() {
  float age = vBolt.x;
  float power = vBolt.y;
  ivec2 p = ivec2(floor(vAt));
  bool white = age < 0.06;
  bool blue = age < 0.17;
  bool seen = age < 0.32;
  float glow = white ? 1.0 : blue ? 0.7 : max(0.0, 0.5 - (age - 0.17) * 1.2);
  vec2 far = vec2(p) * uPixel / (uReach * (0.55 + 0.45 * power));
  far.y *= 1.35;
  float lit = max(0.0, 1.0 - length(far)) * glow * power;
  lit = floor(lit * 4.0 + sieve(p)) / 4.0;
  vec4 c = vec4(iceStep(0.3) * lit * 0.36, lit * 0.12);

  float here = boltAt(p);
  if (here > 0.0 && seen) {
    float t = (here > 0.95 ? 0.0 : 0.2) + (white ? 0.0 : blue ? 0.3 : 0.5);
    float a = white ? 1.0 : blue ? 0.85 : 0.55;
    c = vec4(iceStep(t) * a, a);
  } else if (white) {
    // A pixel of blue on both sides of it.
    float near = max(boltAt(p + ivec2(1, 0)), boltAt(p - ivec2(1, 0)));
    if (near > 0.95) c = vec4(iceStep(0.5) * 0.55, 0.4);
  }
  if (c.a <= 0.0) discard;
  fragColor = c;
}
