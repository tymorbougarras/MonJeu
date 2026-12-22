#version 300 es
precision highp float;

// One slice of the clouds, seen above the ball. A few of them, each smaller
// and higher than the one before, make clouds with a thickness.

#include_noise

const float PI = 3.14159265;

uniform sampler2D uClouds;
uniform vec3 uSun;
uniform int uSunMode;
uniform float uThick;   // this slice keeps what is thicker than that
uniform float uHigh;    // 0 the lowest slice .. 1 the highest
uniform float uCloudy;
uniform float uTime;
uniform int uStyle;

in vec2 vSheet;
in vec3 vFacing;
out vec4 fragColor;

void main() {
  float c = texture(uClouds, vSheet).r;
  if (c < uThick) discard;
  float lon = (vSheet.x - 0.5) * 2.0 * PI;
  float lat = (0.5 - vSheet.y) * PI;
  float cl = cos(lat), sl = sin(lat), co = cos(lon), so = sin(lon);
  float height = dot(vec3(cl * so, sl, cl * co), uSun);
  float day = uSunMode == 1 ? smoothstep(-0.22, 0.18, height) : uSunMode == 0 ? 1.0 : 0.0;
  // The side away from the sun is darker: look a little toward it.
  vec2 off = vec2(dot(uSun, vec3(co, 0.0, -so)) / max(0.25, cl) / (2.0 * PI),
                  -dot(uSun, vec3(-sl * so, cl, -sl * co)) / PI) * 0.035;
  float lit = 0.80 + 0.20 * uHigh + 0.10 * smoothstep(uThick, uThick + 0.4, c);
  lit -= 0.16 * step(uThick + 0.05, texture(uClouds, vSheet + off).r);
  bool edge = uHigh == 0.0 && c < uThick + 0.045;
  vec3 col;
  float solid = mix(0.42, 0.94, uHigh);
  if (uStyle == 1) {
    col = mix(vec3(0.55, 0.42, 0.28), vec3(0.96, 0.88, 0.70), day) * floor(lit * 4.0 + 0.5) / 4.0;
    if (edge) col = vec3(0.30, 0.19, 0.11);
    solid = 0.88;
  } else if (uStyle == 2) {
    col = mix(vec3(0.10, 0.10, 0.11), vec3(0.62, 0.60, 0.57), day);
    solid = 0.38;
  } else {
    col = mix(vec3(0.13, 0.16, 0.27), vec3(0.97, 0.985, 1.0), day) * floor(lit * 6.0) / 6.0;
  }
  if (uStyle != 1 && uSunMode == 1) {
    col = mix(col, vec3(1.0, 0.70, 0.52), exp(-pow(height / 0.12, 2.0)) * 0.42);
  }
  // Storms: the thickest clouds light up from inside, more often at night.
  if (c > 0.72) {
    vec2 place = vSheet * vec2(48.0, 24.0);
    vec3 cell = vec3(floor(place), floor(uTime * 7.0));
    float flash = step(0.985, hash31(cell)) * step(0.35, hash31(cell + 5.0));
    // A glow through the cloud, in steps, not a lit square.
    flash *= floor(smoothstep(0.52, 0.08, length(fract(place) - 0.5)) * 4.0 + 0.3) / 4.0;
    col += (uStyle == 2 ? vec3(1.0, 0.7, 0.3) : vec3(0.75, 0.82, 1.0)) * flash * mix(0.7, 0.12, day);
  }
  if (uHigh == 0.0) solid *= smoothstep(uThick - 0.02, uThick + 0.16, c);
  fragColor = vec4(col, solid * uCloudy * smoothstep(0.12, 0.42, vFacing.z));
}
