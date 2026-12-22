#version 300 es
precision highp float;

// The sky, one drawn pixel for a square of the screen's.

uniform sampler2D uSky;
uniform float uPixel;
out vec4 fragColor;

void main() {
  fragColor = vec4(texelFetch(uSky, ivec2(gl_FragCoord.xy / uPixel), 0).rgb, 1.0);
}
