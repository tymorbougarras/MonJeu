// Where armies fight (ArmyPlaces.clashes), by cell: the low bits of who
// attacks (r) and who defends (g), how hard (b) and how well it goes for the
// first (a). They face each other over the nearest border.
uniform sampler2D uClashes;
uniform sampler2D uFront;

struct Fight {
  vec2 toward; // over the line, from the soldier's own side
  float far;   // how far the line is, tiles
  float heat;
  float edge;  // -1..1: how well it goes for the soldier's side
};

Fight fightAt(vec2 p, uint owner) {
  Fight r = Fight(vec2(0.0), 0.0, 0.0, 0.0);
  ivec2 size = textureSize(uClashes, 0);
  vec4 f = texelFetch(uClashes, clamp(ivec2(p / uCell), ivec2(0), size - 1), 0);
  if (f.b < 0.02) return r;
  uvec2 who = uvec2(f.rg * 255.0 + 0.5);
  uint me = owner & 255u;
  if (who.r != me && who.g != me) return r;
  vec4 front = texelFetch(uFront, blockOf(p), 0);
  if (front.a < 0.5) return r;
  vec2 way = floor(front.rg * 255.0 + 0.5) - 128.0;
  float far = length(way);
  if (far > 0.0) r.toward = way / far;
  r.far = far * uBlock;
  r.heat = f.b;
  r.edge = (f.a * 2.0 - 1.0) * (who.r == me ? 1.0 : -1.0);
  return r;
}
