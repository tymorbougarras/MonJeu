#version 300 es
precision highp float;

in vec4 vColor;
flat in float vBig;
out vec4 fragColor;

void main() {
  // The larger points lose their corners: a spark, not a brick.
  if (vBig > 2.5) {
    vec2 q = abs(floor(gl_PointCoord * vBig) + 0.5 - vBig * 0.5);
    if (q.x + q.y > vBig * 0.5 + 0.6) discard;
  }
  fragColor = vColor;
}
