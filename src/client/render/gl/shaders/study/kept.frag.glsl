#version 300 es
precision highp float;

// The ground of the study view as it was painted aside, as large as the screen.

uniform sampler2D uKept;

out vec4 fragColor;

void main() {
  fragColor = vec4(texelFetch(uKept, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);
}
