#version 300 es
precision mediump float;

// What grows, from the cache.

uniform sampler2D uCache;
uniform float uThick;  // how much of the country's colour it hides

in highp vec2 vUV;
in highp float vThere;
out vec4 fragColor;

void main() {
  vec4 c = texture(uCache, vUV);
  if (c.a == 0.0) discard;
  // A plant (GROWN in looks.glsl), or a known place (KNOWN); one in the sea has
  // no country's colour to let through.
  float full = c.a < 0.8
    ? c.a / 0.7 * uThick * vThere
    : min(1.0, uThick * (c.a < 0.95 ? 1.14 : 2.1)) * mix(1.0, vThere, 0.35);
  fragColor = vec4(c.rgb, full);
}
