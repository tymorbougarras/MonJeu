#version 300 es
precision highp float;

// The clouds, drawn a few times a second into a small picture of the world:
// rows of latitude, cut into pixels that stay about square up to the poles.

#include_noise
#include_clouds

uniform float uTime;
uniform vec2 uSize;
uniform sampler2D uRelief;
uniform vec3 uHome;  // the player's country, on the ball
out vec4 fragColor;

const float PI = 3.14159265;

void main() {
  float lat = (0.5 - (floor(gl_FragCoord.y) + 0.5) / uSize.y) * PI;
  float n = max(8.0, floor(uSize.x * cos(lat)));
  float lon = ((floor(gl_FragCoord.x / uSize.x * n) + 0.5) / n - 0.5) * 2.0 * PI;
  float c = cloudCover(lon, lat, uTime);
  // Thin over land, and open over the player's own country.
  float land = textureLod(uRelief, vec2(lon / (2.0 * PI) + 0.5, 0.5 - lat / PI), 2.0).a;
  c = min(c - land * 0.24, mix(1.0, 0.58, land));
  float near = acos(clamp(dot(cloudPoint(lon, lat), uHome), -1.0, 1.0));
  c -= 0.8 * smoothstep(0.34, 0.14, near);
  fragColor = vec4(clamp(c, 0.0, 1.0), 0.0, 0.0, 1.0);
}
