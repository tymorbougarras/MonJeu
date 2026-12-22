#version 300 es
precision highp float;
precision highp usampler2D;

// A soldier: the country's colour, much darker, with a lighter head when he
// is big enough on screen to have one. Only ever on my own land.
uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform uint uMine;
uniform float uManPx; // his side, in screen px

in vec2 vTile;
in vec2 vIn;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);

void main() {
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) discard;
  if ((texelFetch(uTiles, t, 0).r & OWNER) != uMine) discard;
  if (uManPx >= 4.0 && vIn.y < 0.34) {
    fragColor = vec4(1.0, 0.95, 0.85, 0.42);
    return;
  }
  fragColor = vec4(0.0, 0.0, 0.0, 0.62);
}
