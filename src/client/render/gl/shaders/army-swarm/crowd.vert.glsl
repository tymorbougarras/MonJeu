#version 300 es
precision highp float;
precision highp usampler2D;

// Puts each soldier on its pixel of the ground in view. Those that fight
// surge at the line and fall back, in waves that run through the crowd: the
// better it goes for them, the further they strike.
uniform highp usampler2D uSoldiers;
uniform usampler2D uTiles;
uniform float uCell;
uniform float uNow;
//#window
//#clash

flat out vec4 vOne;
//#soldier

const float WAVE = 15.0;      // ticks from one to the next
const float WAVE_LONG = 11.0; // tiles between two

void main() {
  int side = textureSize(uSoldiers, 0).x;
  Soldier s = soldierOf(texelFetch(uSoldiers, ivec2(gl_VertexID % side, gl_VertexID / side), 0));
  gl_PointSize = 1.0;
  gl_Position = vec4(-2.0, -2.0, 0.0, 1.0);
  vOne = vec4(0.0);
  if (s.owner == 0u || s.wades) return;
  // A little lighter or darker than the others: a crowd, not a blot.
  float tone = 0.8 + 0.4 * part(scramble(uint(gl_VertexID)));
  float shown = floor(s.life * 3.0 + 0.5) / 3.0;
  vec2 at = s.at;
  ivec2 cells = textureSize(uClashes, 0);
  vec4 f = texelFetch(uClashes, clamp(ivec2(at / uCell), ivec2(0), cells - 1), 0);
  if (f.b > 0.02 && !s.walks) {
    vec2 over = f.rg * 2.0 - 1.0;
    float edge = f.a * 2.0 - 1.0;
    uint there = texelFetch(uTiles, ivec2(at + over * 6.0), 0).r & uint(OWNER_MASK);
    uint back = texelFetch(uTiles, ivec2(at - over * 6.0), 0).r & uint(OWNER_MASK);
    if (there == s.owner && back != s.owner) {
      over = -over;
      edge = -edge;
    }
    float deep = dot(at, over);
    float along = dot(at, vec2(-over.y, over.x));
    float a = 6.2831853 * (uNow / WAVE - deep / WAVE_LONG) + 1.5 * sin(along / 7.0);
    // A slow draw back, then a rush.
    float w = sin(a + 0.6 * sin(a));
    float high = f.b * (0.9 + 0.8 * edge);
    vec2 to = at + over * high * (w - 0.3 + 0.3 * edge);
    if (to.x > 0.0 && to.y > 0.0) at = to;
    tone *= 1.0 + 0.3 * f.b * max(0.0, w);
  }
  // Those who walk apart (b); a few of those who stand catch the light (g).
  float man = 0.5 * tone * shown;
  vOne = s.walks ? vec4(0.0, 0.0, man, 0.0) : part(scramble(uint(gl_VertexID) + 5u)) < 0.16 ? vec4(0.0, man, 0.0, 0.0) : vec4(man, 0.0, 0.0, 0.0);
  vec2 size = vec2(uRound + 1);
  gl_Position = vec4((vec2(blockOf(at)) + 0.5) / size * 2.0 - 1.0, 0.0, 1.0);
}
