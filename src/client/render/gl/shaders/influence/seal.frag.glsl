#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// Seen from afar, a port under embargo is closed by a small arc on the water,
// from shore to shore: cream, bordeaux at its two ends only (the batteries'
// buoys are the bordeaux ones). From closer the boom itself shows
// (places/Influences.ts).
uniform usampler2D uTerrain;
uniform float uPixel;   // side of one drawn pixel, tiles
uniform vec2 uPort;
uniform vec3 uArc;      // where its middle is, how far it goes round on each
                        // side (radians), tiles from the port
uniform float uAlpha;

in vec2 vWorld;
out vec4 fragColor;

const float PI = 3.14159265;
const vec3 CREAM = vec3(0.97, 0.93, 0.85);
const vec3 WINE = vec3(0.56, 0.16, 0.26);

bool landAt(vec2 at) {
  ivec2 t = ivec2(floor(at));
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return true;
  return (texelFetch(uTerrain, t, 0).r & 128u) != 0u;
}

void main() {
  vec2 px = floor(vWorld / uPixel);
  vec2 at = (px + 0.5) * uPixel;
  vec2 d = at - uPort;
  float turn = mod(atan(d.y, d.x) - uArc.x + PI, 2.0 * PI) - PI;
  // Never a perfect arc.
  float r = uArc.z * (1.0 + 0.07 * sin(turn * 5.0 + uPort.x));
  if (abs(length(d) - r) > 0.5 * max(uPixel * 1.3, 1.7)) discard;
  if (abs(turn) > uArc.y || landAt(at)) discard;
  float step_ = 1.9 * uPixel / r;
  bool end = abs(turn) + step_ > uArc.y;
  for (int i = -1; i < 2 && !end; i += 2) {
    float a = uArc.x + turn + float(i) * step_;
    end = landAt(uPort + r * vec2(cos(a), sin(a)));
  }
  fragColor = vec4(end ? WINE : CREAM, uAlpha);
}
