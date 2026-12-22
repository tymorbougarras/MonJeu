#version 300 es
precision highp float;

// The reach of the defences against bombs, as one outline: chunky dashes in
// the map's own pixels, with ink around them.

in vec2 vWorld;
flat in vec2 vCenter;
flat in float vRadius;
flat in vec4 vColor;
flat in vec2 vArcBounds;
flat in float vSpin;

uniform float uTime;
uniform float uStrokeWidth;    // ring half-width (map pixels)
uniform float uDashLen;        // dash length (map pixels)
uniform float uGapLen;         // gap length (map pixels)
uniform float uRotationSpeed;  // rotation (map pixels/sec)
uniform float uAlpha;          // base opacity

out vec4 fragColor;

const float TWO_PI = 6.2831853;

void main() {
  // Pixels of half a tile, doubled until they show.
  float px = 0.5;
  float tile = fwidth(vWorld.x);
  for (int i = 0; i < 7 && px < tile * 2.2; i++) px *= 2.0;
  vec2 p = (floor(vWorld / px) + 0.5) * px - vCenter;
  float edge = abs(length(p) - vRadius) / px;
  if (edge > uStrokeWidth + 1.0) discard;

  // Only the part of the circle that no other one covers.
  float angle = atan(p.y, p.x);
  float normAngle = angle < 0.0 ? angle + TWO_PI : angle;
  if (vArcBounds.y - vArcBounds.x < TWO_PI - 0.001 &&
      (normAngle < vArcBounds.x || normAngle > vArcBounds.y)) discard;

  float along = angle * vRadius / px;
  float phase = mod(along + floor(uTime * uRotationSpeed * vSpin), uDashLen + uGapLen);
  if (phase > uDashLen + 1.0) discard;

  bool ink = edge > uStrokeWidth || phase > uDashLen || phase < 1.0;
  float alpha = uAlpha * vColor.a * (ink ? 0.6 : 1.0);
  if (alpha < 0.01) discard;
  fragColor = vec4(ink ? vColor.rgb * 0.18 : vColor.rgb, alpha);
}
