#version 300 es
precision highp float;

// Colours step through a short ramp as the particle ages; it never fades
// smoothly. Premultiplied: alpha 0 with colour adds light.
flat in float vLife;
flat in float vRamp;
flat in vec3 vColor;
flat in float vSeed;
in vec2 vIn;
flat in float vFace;
flat in float vCorner;
out vec4 fragColor;

#include_ramp

void main() {
  float t = vLife;
  vec3 c;
  float a = 1.0;
  float glow = 0.0; // 1 = adds light instead of covering
  if (vRamp < 0.5) {
    // Spark: white-hot, gold, orange, gone.
    c = fireStep(t * 0.72);
    glow = 0.65;
    a = t < 0.75 ? 1.0 : 0.6;
  } else if (vRamp < 1.5) {
    // Fire that turns to smoke.
    c = fireStep(0.12 + t);
    a = t < 0.7 ? 0.95 : 0.55;
  } else if (vRamp < 2.5) {
    // Smoke.
    c = smokeStep(vSeed * 0.5 + t * 0.6);
    a = t < 0.25 ? 0.6 : t < 0.6 ? 0.45 : 0.22;
  } else if (vRamp < 3.5) {
    // Dust off the ground.
    c = mix(vec3(0.86, 0.77, 0.62), vec3(0.6, 0.52, 0.47), step(0.5, t));
    a = t < 0.4 ? 0.65 : t < 0.75 ? 0.4 : 0.2;
  } else if (vRamp < 4.5) {
    // Foam and spray.
    c = t < 0.4 ? vec3(0.97, 0.98, 1.0) : vec3(0.74, 0.86, 0.95);
    a = t < 0.35 ? 0.85 : t < 0.7 ? 0.5 : 0.25;
  } else if (vRamp < 5.5) {
    // The country's colour, out of a white flash.
    c = t < 0.07 ? vec3(1.0, 0.98, 0.92) : mix(vColor, vec3(1.0), t < 0.45 ? 0.45 : 0.12);
    glow = 0.35;
    a = t < 0.6 ? 0.9 : 0.5;
  } else if (vRamp < 6.5) {
    // Champagne gold, twinkling.
    float beat = step(0.5, fract(vSeed * 7.0 + t * 5.0));
    c = mix(vec3(0.843, 0.706, 0.416), vec3(1.0, 0.96, 0.8), beat);
    glow = 0.3;
    a = t < 0.75 ? 1.0 : 0.5;
  } else if (vRamp < 7.5) {
    // Ground just taken: the conqueror's colour lights up, over the tile.
    c = mix(vColor, vec3(1.0), t < 0.15 ? 0.6 : 0.22);
    glow = 0.45;
    a = t < 0.3 ? 0.62 : t < 0.65 ? 0.4 : 0.18;
  } else if (vRamp < 8.5) {
    // Tracer: a shot across the border.
    c = vec3(1.0, 0.93, 0.68);
    glow = 0.8;
  } else if (vRamp < 9.5) {
    // Electric spark: white, blue, out; it never burns steadily.
    c = iceStep(t * 0.85);
    glow = 0.7;
    a = fract(vSeed * 5.0 + t * 9.0) < 0.25 ? 0.35 : 1.0;
  } else if (vRamp > 12.5) {
    // A soldier: a pale helmet over a shade of their country, darker than the
    // ground, or lighter where the ground is dark (a dark country, the night).
    // Some hold a torch.
    bool torch = vSeed > 0.495;
    float day = clamp((vSeed - (torch ? 0.5 : 0.0)) / 0.49, 0.0, 1.0);
    // The land shows through its country's colour, which it lightens.
    vec3 ground = mix(vColor, vec3(0.55), 0.4) * mix(0.55, 1.0, day);
    bool dark = dot(ground, vec3(0.299, 0.587, 0.114)) < 0.33;
    if (vIn.y >= 0.36) c = dark ? mix(ground, vec3(1.0, 0.95, 0.86), 0.36) : vColor * 0.38;
    else if (torch) c = vec3(1.0, 0.76, 0.34);
    else c = mix(vColor, vec3(1.0, 0.97, 0.9), dark ? 0.72 : 0.5) * mix(0.8, 1.0, day);
    if (torch && vIn.y < 0.36) glow = 0.5;
  } else if (vRamp > 11.5) {
    // A slab of ice: it turns over and catches the light, and shines no more.
    c = vec3(0.86, 0.93, 0.98) * (fract(vSeed * 3.0 + t * 2.5) < 0.6 ? 1.0 : 0.74);
    a = t < 0.88 ? 1.0 : 0.55;
  } else if (vRamp < 10.5) {
    // A clod of earth: it stays what it is.
    c = earthStep(0.45 + vSeed * 0.5);
    a = t < 0.9 ? 1.0 : 0.5;
  } else {
    // A coin: lit from the upper left, bright when it faces us.
    vec2 off = abs(vIn - 0.5);
    if (vCorner > 0.0 && off.x > 0.5 - vCorner && off.y > 0.5 - vCorner) discard;
    float lit = vIn.x + vIn.y;
    c = lit < 0.7 ? vec3(1.0, 0.93, 0.62) : lit < 1.35 ? vec3(0.93, 0.74, 0.3) : vec3(0.6, 0.41, 0.14);
    if (vFace > 0.93) c = mix(c, vec3(1.0, 0.97, 0.78), 0.35);
    a = t < 0.92 ? 1.0 : 0.5;
  }
  fragColor = vec4(c * a, a * (1.0 - glow));
}
