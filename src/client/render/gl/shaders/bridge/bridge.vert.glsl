#version 300 es
precision highp float;

// A military bridge: its picture up close, a plain bar from afar.

layout(location = 0) in vec2 aPos;

uniform mat3 uCamera;
uniform vec4 uBox;         // where it lies: from, to (tiles)
uniform vec2 uSize;        // of its picture, atlas pixels
uniform vec2 uFoot;        // the middle of it, tiles
uniform vec2 uMapSize;
uniform int uSunMode;      // as in composite.frag.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform float uAmbient;

out vec2 vAt;              // atlas pixels
out vec2 vTile;
flat out float vDay;       // 1 day, 0 night

const float PI = 3.14159265;

void main() {
  vAt = aPos * uSize;
  vTile = mix(uBox.xy, uBox.zw, aPos);
  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  if (uSunMode == 1) {
    vec2 w = uFoot / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    level = floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  }
  vDay = level;
  vec3 clip = uCamera * vec3(vTile, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
