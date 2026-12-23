#version 300 es
precision highp float;

// A level crossing: what lies between the rails, the lines where people stop,
// and the arms (CrossingPass.ts).

layout(location = 0) in vec2 aPos;    // 0..1
layout(location = 1) in vec4 aSpot;   // its middle, pixels; which way the road goes
layout(location = 2) in vec4 aTracks; // which way the tracks go; half the road's width; which part
layout(location = 3) in vec4 aLooks;  // material, style, how low the arms are, lights: 0 off, 1 on, 2 no sign
layout(location = 4) in float aLeft;  // 1: they drive on the left

uniform mat3 uCamera;
uniform vec2 uMapSize;
uniform int uSunMode;      // as in composite.frag.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform float uAmbient;

out vec2 vAt;              // atlas pixels
flat out vec2 vSpot;
flat out vec2 vRoad;
flat out vec2 vTracks;
flat out float vHalf;
flat out int vPart;
flat out ivec2 vPaint;
flat out float vLow;
flat out float vLit;
flat out float vSide;      // 1 people keep to the right, -1 to the left
flat out float vDay;       // 1 day, 0 night

const float PI = 3.14159265;

void main() {
  vSpot = aSpot.xy;
  vRoad = aSpot.zw;
  vTracks = aTracks.xy;
  vHalf = aTracks.z;
  vPart = int(aTracks.w + 0.5);
  vPaint = ivec2(aLooks.xy + 0.5);
  vLow = aLooks.z;
  vLit = aLooks.w;
  vSide = 1.0 - 2.0 * aLeft;

  vec2 p = aPos * 2.0 - 1.0;
  vec2 across = vec2(-vRoad.y, vRoad.x);
  if (vPart == 0) {
    float s = max(0.5, abs(vRoad.x * vTracks.y - vRoad.y * vTracks.x));
    float far = (float(BED) * 0.5 + vHalf * sqrt(1.0 - min(1.0, s * s))) / s + 1.0;
    vAt = vSpot + vRoad * p.x * far + across * p.y * (vHalf + 1.0);
  } else if (vPart == 1) {
    vAt = vSpot + vRoad * p.x * 1.5 + across * p.y * (vHalf + 1.0);
  } else {
    vAt = vSpot + p * (2.0 * vHalf + 10.0);
  }

  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  if (uSunMode == 1) {
    vec2 w = vSpot / float(PX) / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    level = floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  }
  vDay = level;

  vec3 clip = uCamera * vec3(vAt / float(PX), 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
