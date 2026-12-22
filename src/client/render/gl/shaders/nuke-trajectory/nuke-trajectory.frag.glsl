#version 300 es
precision highp float;

// The way a bomb will take, in the map's own pixels: chunky dashes that run
// to the target, dots where it flies too high to be shot at, and fading red
// past the point where a defence would bring it down.

in float vT;
in float vArcDist;
in vec2 vWorld;
in vec2 vCurve;
in vec2 vTangent;

uniform float uTime;                 // seconds
uniform float uTUntargetableStart;   // -1 = no zone
uniform float uTUntargetableEnd;     // -1 = no zone
uniform float uTSamIntercept;        // 1.0 = no intercept
uniform vec4 uDashPattern;           // map pixels: (dash, gap) low, (dash, gap) high
uniform vec3 uLineColor;
uniform vec3 uInterceptColor;
uniform vec3 uOutlineColor;
uniform vec3 uInterceptOutlineColor;
uniform float uPixel;                // side of a drawn pixel, in tiles

out vec4 fragColor;

void main() {
  // The drawn pixel's own place along and across the curve.
  vec2 p = (floor(vWorld / uPixel) + 0.5) * uPixel;
  vec2 along = normalize(vTangent);
  vec2 off = p - vCurve;
  float across = abs(dot(off, vec2(-along.y, along.x))) / uPixel;
  float dist = (vArcDist + dot(off, along)) / uPixel;

  bool high = uTUntargetableStart >= 0.0 && vT >= uTUntargetableStart &&
              vT <= uTUntargetableEnd;
  bool lost = vT >= uTSamIntercept;
  vec2 dash = high ? uDashPattern.zw : uDashPattern.xy;
  float period = dash.x + dash.y;
  float step_ = mod(dist - floor(uTime * (lost ? 0.0 : 14.0)), period);
  if (step_ > dash.x + 1.0) discard;

  bool core = across < 0.75 && step_ > 0.5 && step_ < dash.x + 0.5;
  if (!core && across > 1.75) discard;
  vec3 color = lost ? uInterceptColor : uLineColor;
  if (core) {
    // The head of each dash is brighter: it shows which way it goes.
    if (!lost && step_ > dash.x - 1.0) color = mix(color, vec3(1.0), 0.6);
    fragColor = vec4(color, lost ? 0.75 : 1.0);
  } else {
    fragColor = vec4(lost ? uInterceptOutlineColor : uOutlineColor, 0.7);
  }
}
