#version 300 es
precision highp float;

// Behind the globe: deep space in MUN'int ink, a few stars, and the glow
// of the atmosphere around the ball. Fades in with the globe.

uniform vec2 uView;     // canvas px
uniform float uRadius;  // globe radius, canvas px
uniform float uMorph;
uniform float uTime;
uniform vec3 uFlatBg;   // the flat map's background colour

in vec2 vPos; // canvas px, origin at the centre
out vec4 fragColor;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  float r = length(vPos) / uRadius;
  vec3 space = mix(vec3(0.07, 0.05, 0.11), vec3(0.02, 0.02, 0.05),
                   clamp(length(vPos) / length(uView), 0.0, 1.0));
  vec2 cell = floor(vPos / 3.0);
  float star = hash(cell);
  if (star > 0.9975) {
    float tw = 0.6 + 0.4 * sin(uTime * 1.7 + star * 90.0);
    space += vec3(0.85, 0.82, 0.95) * tw * (star - 0.9975) * 400.0;
  }
  // Atmosphere glow just outside the rim.
  float glow = exp(-abs(r - 1.0) * 14.0);
  space += vec3(0.42, 0.40, 0.85) * glow * 0.55 * smoothstep(0.6, 1.0, uMorph);
  fragColor = vec4(mix(uFlatBg, space, uMorph), 1.0);
}
