#version 300 es
precision highp float;

// Where a resource site may stand: each such land tile glows fluo green,
// brighter along the zone's edge, under a slow shimmer of light. Tiles of
// a full region are grey. The mask holds 0 (no), 1 (open), 2 (open, and the
// player already has sites there) or 3 (full), one byte per tile; 4 to 6
// mark the border stretch a click would attack and its glow, fading across
// the line (FrontHoverController); 7 is where a bridge could go, were there
// the gold for it: a dull red.

in vec2 vTile;

uniform vec4 uBox;
uniform sampler2D uMask;
uniform float uTime;

out vec4 fragColor;

int cell(ivec2 t) {
  ivec2 size = ivec2(uBox.zw);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return 0;
  return int(texelFetch(uMask, t, 0).r * 255.0 + 0.5);
}

void main() {
  vec2 local = vTile - uBox.xy;
  ivec2 t = ivec2(floor(local));
  int v = cell(t);
  if (v == 0) discard;
  bool edge =
    cell(t + ivec2(1, 0)) == 0 || cell(t - ivec2(1, 0)) == 0 ||
    cell(t + ivec2(0, 1)) == 0 || cell(t - ivec2(0, 1)) == 0;

  if (v >= 4 && v <= 6) {
    // A front a click would attack: a warm button-like glow that pulses,
    // brightest on the line and fading into the land across it.
    float pulse = 0.5 + 0.5 * sin(uTime * 5.0);
    vec3 gold = vec3(1.0, 0.84, 0.45);
    vec3 hot = vec3(1.0, 0.97, 0.88);
    if (v == 4) {
      fragColor = vec4(mix(gold, hot, pulse), 0.95);
    } else if (v == 5) {
      fragColor = vec4(gold, 0.55 + 0.25 * pulse);
    } else {
      fragColor = vec4(gold, 0.22 + 0.18 * pulse);
    }
    return;
  }
  vec3 green = vec3(0.24, 1.0, 0.38);
  vec3 grey = vec3(0.62, 0.64, 0.66);
  if (v == 7) grey = vec3(0.72, 0.3, 0.28);
  bool shut = v == 3 || v == 7;
  vec3 col = shut ? grey : green;
  // A soft light travelling across the zone, never a flat fill.
  float wave = 0.5 + 0.5 * sin(vTile.x * 0.045 + vTile.y * 0.03 - uTime * 1.6);
  float breathe = 0.85 + 0.15 * sin(uTime * 2.2);
  float a = shut ? 0.22 : (0.3 + 0.16 * wave) * breathe;
  if (edge) {
    a = shut ? 0.5 : 0.92;
    col = shut ? grey : mix(green, vec3(0.85, 1.0, 0.85), 0.35);
  } else if (v == 2) {
    // Held: a little whiter, so the player sees where they already are.
    col = mix(green, vec3(1.0), 0.25);
  }
  fragColor = vec4(col, a);
}
