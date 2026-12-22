#version 300 es
precision highp float;

// Where a bomb in the air will fall: a sight in the map's own pixels. The
// outer ring, how far it reaches, turns in chunky dashes; four marks close in
// on the target; what is lost for sure is hatched.

in vec2 vWorld;
flat in vec2 vCenter;
flat in float vInnerRadius;
flat in float vOuterRadius;
flat in float vRelation;        // 0 = self, 1 = ally, 2 = enemy

uniform float uTime;            // seconds
uniform vec4 uTelegraphStyle;   // (strokeWidth, dashLen, gapLen, rotationSpeed)
uniform vec4 uTelegraphAlpha;   // (baseAlpha, pulseAmplitude, pulseSpeed, fillAlphaOffset)
uniform vec3 uColorSelf;
uniform vec3 uColorAlly;
uniform vec3 uColorEnemy;

out vec4 fragColor;

const float TAU = 6.2831853;

void main() {
  // Pixels of half a tile, doubled until they show.
  float px = 0.5;
  float tile = fwidth(vWorld.x);
  for (int i = 0; i < 7 && px < tile * 2.4; i++) px *= 2.0;
  vec2 p = (floor(vWorld / px) + 0.5) * px - vCenter;
  float d = length(p);
  float stroke = uTelegraphStyle.x * px * 0.6;

  vec3 color = vRelation < 0.5 ? uColorSelf
             : vRelation < 1.5 ? uColorAlly
             : uColorEnemy;
  float beat = uTelegraphAlpha.x +
               uTelegraphAlpha.y * (step(0.0, sin(uTime * uTelegraphAlpha.z)) * 2.0 - 1.0);

  // The outer ring, in dashes that turn.
  float period = uTelegraphStyle.y + uTelegraphStyle.z;
  float dashes = max(12.0, floor(TAU * vOuterRadius / (period * px * 0.9)));
  float turn = atan(p.y, p.x) / TAU * dashes + uTime * uTelegraphStyle.w * 0.06;
  bool dash = fract(turn) < uTelegraphStyle.y / period;
  float outer = abs(d - vOuterRadius);
  float inner = abs(d - vInnerRadius);

  // Four marks that close in on the ring, again and again.
  float close = fract(uTime * 0.7);
  vec2 q = abs(p);
  float along = max(q.x, q.y) - vOuterRadius * (1.12 - 0.1 * floor(close * 5.0) / 5.0);
  float across = min(q.x, q.y);
  float reach = max(3.0 * px, vOuterRadius * 0.09);
  bool mark = across < px * 0.9 + max(0.0, along) * 0.5 && along > -reach * 0.2 && along < reach;

  float alpha = 0.0;
  vec3 c = color;
  if (mark) {
    alpha = beat;
    c = mix(color, vec3(1.0, 0.97, 0.88), 0.45);
  } else if (outer < stroke && dash) {
    alpha = beat;
  } else if (inner < stroke * 0.7) {
    alpha = beat;
    c = mix(color, vec3(1.0, 0.97, 0.88), 0.25);
  } else if ((outer < stroke + px && dash) || inner < stroke * 0.7 + px) {
    // Ink around the strokes, so that they show on any country.
    c = color * 0.18;
    alpha = 0.55;
  } else if (d < vInnerRadius) {
    float hatch = mod(floor((p.x + p.y) / px) - floor(uTime * 5.0), 6.0);
    alpha = max(0.0, beat - uTelegraphAlpha.w) * (hatch < 2.0 ? 1.25 : 0.45);
  }
  if (alpha < 0.01) discard;
  fragColor = vec4(c, alpha);
}
