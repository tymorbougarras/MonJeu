#version 300 es
precision highp float;

// A layer as it was painted for this view (KeptPicture.ts).
uniform sampler2D uPicture;
// Where it begins on the map, tiles, and how many of its pixels make a tile:
// 0 when it was painted for the screen, pixel for pixel.
uniform vec3 uWindow;

in vec2 vWorldPos;
out vec4 fragColor;

void main() {
  ivec2 at = uWindow.z > 0.0
    ? ivec2(floor((vWorldPos - uWindow.xy) * uWindow.z))
    : ivec2(gl_FragCoord.xy);
  fragColor = texelFetch(uPicture, at, 0);
}
