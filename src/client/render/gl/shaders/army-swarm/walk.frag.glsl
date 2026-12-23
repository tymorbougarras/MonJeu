#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;

// One step of every soldier of the armies in view. Where the troops are, how
// many, and which way they go comes from ArmyPlaces: each cell shows as many
// soldiers as it has troops, standing and walking. When some set off, it is
// soldiers that stood there who do, and they stand again where the troops
// stop. In between they fall in behind each other, part before what they
// can't cross and come together behind it; at rest they mill about.
uniform highp usampler2D uSoldiers;
uniform usampler2D uTiles;
uniform usampler2D uWalking;
uniform sampler2D uShares;
uniform sampler2D uCensus;
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform sampler2D uDrift;
uniform vec4 uWindow;  // tiles
uniform float uCell;
uniform float uTicks;  // how long this step is
uniform float uNow;    // ticks
uniform uint uTurn;
uniform float uShare;  // of the soldiers called for that there are
uniform float uTries;  // soldiers waiting, per cell in view
uniform bool uAtOnce;  // the view just changed: everybody in place
//#window
//#standing
//#cover
//#clash
//#soldier

layout(location = 0) out uvec4 fragSoldier;

const uint OWNER = uint(OWNER_MASK);
uint seed;

float dice() {
  seed = scramble(seed + 0x9e3779b9u);
  return part(seed);
}

uint ownerAt(vec2 p) {
  ivec2 t = ivec2(floor(p));
  ivec2 size = textureSize(uTiles, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return 4096u;
  return texelFetch(uTiles, t, 0).r & OWNER;
}

bool inWindow(vec2 p) {
  return p.x >= uWindow.x && p.y >= uWindow.y && p.x < uWindow.z && p.y < uWindow.w;
}

vec2 dir(float a) {
  return vec2(cos(a), sin(a));
}

// What an army has in a cell: soldiers there are and soldiers due, those
// that stand (x) and those that walk (y); the way of these; how much of
// the army's land there those who stand cover; and whether they face another
// army (0..1): there they stand in ranks as thick as they are many.
struct Cell {
  vec2 are;
  vec2 due;
  vec2 way;
  float full;
  float faces;
};

Cell cellOf(ivec2 c, uint owner) {
  Cell r = Cell(vec2(0.0), vec2(0.0), vec2(0.0), 0.0, 0.0);
  ivec2 size = textureSize(uStanding, 0);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return r;
  uvec4 st = texelFetch(uStanding, c, 0);
  bool a = st.r == owner;
  if (!a && st.b != owner) return r;
  uvec4 wk = texelFetch(uWalking, c, 0);
  vec4 n = texelFetch(uCensus, c, 0) * 255.0;
  r.are = a ? n.rg : n.ba;
  vec3 land = texelFetch(uShares, c, 0).rgb;
  r.faces = land.b;
  float pixels = uCell * uCell / (uBlock * uBlock);
  r.full = covered(amount(a ? st.g : st.a)) * uShare;
  r.due = vec2(r.full * (a ? land.r : land.g), amount(a ? wk.r : wk.b) * uShare) * pixels;
  uint way = a ? wk.g : wk.a;
  r.way = dir(float(way >> 8u) / 256.0 * TURN) * float(way & 255u) / 255.0 * float(FASTEST);
  return r;
}

// The same around `p`, between the four nearest cells: `pull`, the way to
// where soldiers that stand (xy) and that walk (zw) are missing.
struct Around {
  Cell c;
  vec4 pull;
};

Around around(vec2 p, uint owner) {
  vec2 q = p / uCell - 0.5;
  ivec2 c0 = ivec2(floor(q));
  vec2 f = fract(q);
  Cell c00 = cellOf(c0, owner);
  Cell c10 = cellOf(c0 + ivec2(1, 0), owner);
  Cell c01 = cellOf(c0 + ivec2(0, 1), owner);
  Cell c11 = cellOf(c0 + ivec2(1, 1), owner);
  float w00 = (1.0 - f.x) * (1.0 - f.y);
  float w10 = f.x * (1.0 - f.y);
  float w01 = (1.0 - f.x) * f.y;
  float w11 = f.x * f.y;
  Around r;
  r.c.are = w00 * c00.are + w10 * c10.are + w01 * c01.are + w11 * c11.are;
  r.c.due = w00 * c00.due + w10 * c10.due + w01 * c01.due + w11 * c11.due;
  r.c.faces = w00 * c00.faces + w10 * c10.faces + w01 * c01.faces + w11 * c11.faces;
  r.c.full = w00 * c00.full + w10 * c10.full + w01 * c01.full + w11 * c11.full;
  float walk = w00 * c00.due.y + w10 * c10.due.y + w01 * c01.due.y + w11 * c11.due.y;
  r.c.way = walk <= 0.0 ? vec2(0.0) : (
    w00 * c00.due.y * c00.way + w10 * c10.due.y * c10.way +
    w01 * c01.due.y * c01.way + w11 * c11.due.y * c11.way) / walk;
  vec2 m00 = c00.due - c00.are;
  vec2 m10 = c10.due - c10.are;
  vec2 m01 = c01.due - c01.are;
  vec2 m11 = c11.due - c11.are;
  vec2 px = mix(m10 - m00, m11 - m01, f.y);
  vec2 py = mix(m01 - m00, m11 - m10, f.x);
  vec2 full = max(r.c.due, vec2(4.0));
  r.pull = vec4(px.x / full.x, py.x / full.x, px.y / full.y, py.y / full.y);
  return r;
}

Fight fightAt(vec2 p, uint owner) {
  Fight r = Fight(vec2(0.0), 0.0, 0.0);
  ivec2 size = textureSize(uClashes, 0);
  vec4 f = texelFetch(uClashes, clamp(ivec2(p / uCell), ivec2(0), size - 1), 0);
  if (f.b < 0.02) return r;
  r = Fight(f.rg * 2.0 - 1.0, f.b, f.a * 2.0 - 1.0);
  if (ownerAt(p + r.toward * 6.0) == owner && ownerAt(p - r.toward * 6.0) != owner) {
    r.toward = -r.toward;
    r.edge = -r.edge;
  }
  return r;
}

// The shapes a resting army takes: hollows that open, slide, part it and
// close again. 0..1, as much ground at each height.
float shapes(vec2 p) {
  float a = texture(uDrift, (p + uNow * vec2(0.031, -0.017)) / 56.0).r;
  float b = texture(uDrift, (p.yx + uNow * vec2(-0.023, 0.027)) / 47.0).g;
  float h = 0.5 * (a + b);
  return h < 0.5 ? 2.0 * h * h : 1.0 - 2.0 * (1.0 - h) * (1.0 - h);
}

// How free they are to take these shapes: not where they face another army.
float loose(Cell c) {
  return 1.0 - 0.8 * c.faces;
}

// How good it looks to go to `p`. `free`: how much of a shape they take
// there: a mass that fills the ground has none but its own.
float lures(vec2 p, uint owner, bool walks, float free) {
  if (ownerAt(p) != owner) return -1.0;
  ivec2 b = blockOf(p);
  vec4 g = texelFetch(uGround, b, 0);
  float man = min(1.0, 2.0 * texelFetch(uCrowd, b, 0).r);
  // Tracks draw them, but not into the thick of it.
  float tracks = g.r * (1.0 - 0.75 * g.r);
  return walks ? 2.4 * tracks - 1.4 * g.b : (1.2 * tracks + 2.2 * shapes(p)) * free - 0.3 * man - 0.2 * g.b;
}

void callUp(inout Soldier s) {
  int looks = uAtOnce ? 8 : 2;
  for (int k = 0; k < looks; k++) {
    vec2 p = mix(uWindow.xy, uWindow.zw, vec2(dice(), dice()));
    uint owner = ownerAt(p);
    if (owner == 0u || owner > 4095u) continue;
    Cell here = cellOf(ivec2(p / uCell), owner);
    vec2 missing = here.due - here.are;
    s.walks = missing.y > max(0.5, missing.x);
    float m = s.walks ? missing.y : missing.x;
    if (m < 0.5) continue;
    // Not evenly over the cell: more on the side of its fuller neighbours.
    Around a = around(p, owner);
    float due = s.walks ? here.due.y : here.due.x;
    float near = s.walks ? a.c.due.y : a.c.due.x;
    if (dice() * 1.25 > near / max(1.0, due)) continue;
    if (!s.walks) {
      // They fill the shapes first: as much of them as there are soldiers.
      float full = max(here.full, a.c.full);
      float fits = max(uAtOnce ? 0.02 : 0.12, 0.5 + (shapes(p) - 1.0 + 1.2 * full) * 5.0);
      if (dice() > mix(1.0, fits, loose(a.c))) continue;
    }
    float each = m / max(1.0, uTries * float(looks) * 0.6);
    if (dice() > each * (uAtOnce ? 1.0 : 0.35)) continue;
    s.at = p;
    s.owner = owner;
    s.way = s.walks ? atan(here.way.y, here.way.x) : dice() * TURN;
    s.pace = s.walks ? length(here.way) : 0.0;
    s.life = uAtOnce ? 1.0 : 0.02;
    s.gone = false;
    s.wades = false;
    return;
  }
}

// Two on the same pixel would show as one: a step aside, where there is room.
bool aside(inout Soldier s) {
  if (texelFetch(uCrowd, blockOf(s.at), 0).r < 0.7 || dice() < 0.4) return false;
  float a = dice() * TURN;
  for (int k = 0; k < 4; k++) {
    vec2 p = s.at + dir(a + float(k) * 1.7) * uBlock * (1.0 + dice());
    if (ownerAt(p) != s.owner) continue;
    if (texelFetch(uCrowd, blockOf(p), 0).r > 0.2) continue;
    s.at = p;
    return true;
  }
  return false;
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  Soldier s = soldierOf(texelFetch(uSoldiers, at, 0));
  uint id = uint(at.y * textureSize(uSoldiers, 0).x + at.x);
  seed = scramble(id * 0x9e3779b9u ^ scramble(uTurn));

  if (s.owner == 0u || !inWindow(s.at)) {
    s.owner = 0u;
    s.life = 0.0;
    callUp(s);
    fragSoldier = packed(s);
    return;
  }

  // Shown little by little, and gone little by little.
  if (s.gone) {
    s.life -= uTicks * 0.18;
    if (s.life <= 0.0) s.owner = 0u;
    fragSoldier = packed(s);
    return;
  }
  s.life = min(1.0, s.life + uTicks * 0.16);

  float rank = part(scramble(id + 77u));
  uint here = ownerAt(s.at);
  s.wades = here != s.owner;
  if (here != s.owner && (here != 0u || dice() < 0.05 * uTicks)) {
    // The land it stood on is lost.
    s.gone = true;
    fragSoldier = packed(s);
    return;
  }

  if (aside(s)) {
    fragSoldier = packed(s);
    return;
  }

  Around a = around(s.at, s.owner);
  vec2 over = a.c.are - (a.c.due * 1.08 + 0.7);
  float mine = s.walks ? over.y : over.x;
  if (mine > 0.0) {
    float count = max(1.0, s.walks ? a.c.are.y : a.c.are.x);
    // Too many stand and too few walk: some set off. Or they are there.
    float other = -(s.walks ? over.x : over.y);
    if (other > 0.0 && dice() < min(mine, other) / count * min(1.0, 0.9 * uTicks)) {
      s.walks = !s.walks;
      if (s.walks) s.way = atan(a.c.way.y, a.c.way.x) + (dice() - 0.5);
    } else {
      // Too many for the troops that are there. They don't fall one here and
      // one there: holes open.
      float hole = uAtOnce ? 1.0 : mix(1.0, 2.4 * smoothstep(0.7, 0.2, shapes(s.at)), loose(a.c));
      if (dice() < (mine - max(0.0, other)) / count * hole * (uAtOnce ? 1.0 : 0.25 * uTicks)) {
        s.gone = true;
        if (uAtOnce) s.owner = 0u;
        fragSoldier = packed(s);
        return;
      }
    }
  }

  Fight fight = Fight(vec2(0.0), 0.0, 0.0);
  if (!s.walks) fight = fightAt(s.at, s.owner);

  // The way of the army, or to where soldiers are missing; then what it sees
  // ahead.
  vec2 want = s.walks ? a.c.way + 0.25 * length(a.c.way) * clamp(a.pull.zw, -1.0, 1.0)
    : clamp(a.pull.xy, -1.0, 1.0) * 0.3 + fight.toward * fight.heat * (0.35 + 0.4 * fight.edge);
  float drawn = s.walks ? 0.5 : min(0.35, length(want));
  if (length(want) > 0.02) {
    float off = mod(atan(want.y, want.x) - s.way + 0.5 * TURN, TURN) - 0.5 * TURN;
    s.way += off * min(1.0, drawn * uTicks);
  }
  float far = (s.walks ? 6.0 : 3.0) * uBlock;
  const float WIDE = 0.7;
  float full = min(1.0, a.c.full);
  float free = (1.0 - full) * loose(a.c);
  float ahead = lures(s.at + dir(s.way) * far, s.owner, s.walks, free);
  float left = lures(s.at + dir(s.way - WIDE) * far, s.owner, s.walks, free);
  float right = lures(s.at + dir(s.way + WIDE) * far, s.owner, s.walks, free);
  float bend = 0.0;
  if (ahead < left || ahead < right) {
    bend = left > right ? -1.0 : right > left ? 1.0 : (dice() < 0.5 ? -1.0 : 1.0);
  }
  s.way += (bend * 0.45 + (dice() - 0.5) * (s.walks ? 0.35 : 0.9)) * min(1.5, uTicks);

  // Each at its own pace, and not always the same: they string out, and
  // catch up.
  float pace;
  if (s.walks) {
    float gait = 0.95 + 0.4 * sin(uNow * (0.05 + 0.06 * rank) + rank * 40.0);
    float ahead = dot(a.pull.zw, dir(s.way));
    pace = length(a.c.way) * (gait + 0.35 * clamp(ahead, -1.0, 1.0));
  } else {
    // At rest most stand still. Some take a few steps, and those the hollows
    // come to make for the others.
    float idle = smoothstep(0.86, 1.0, sin(uNow * 0.03 + rank * 90.0));
    float astray = loose(a.c) * (1.0 - smoothstep(-0.15, 0.1, shapes(s.at) - 1.0 + 1.2 * full));
    pace = uBlock * (0.3 * idle + 0.35 * astray + 0.7 * clamp(length(want) - 0.12, 0.0, 0.6));
  }
  s.pace += (pace - s.pace) * min(1.0, 0.5 * uTicks);
  vec2 to = s.at + dir(s.way) * s.pace * uTicks;

  uint there = ownerAt(to);
  if (there == s.owner) {
    ivec2 b1 = blockOf(to);
    // Not on another's feet, when there is room elsewhere.
    if (blockOf(s.at) != b1 && texelFetch(uCrowd, b1, 0).r > 0.3 && dice() < (s.walks ? 0.55 : 0.97)) {
      s.way += (dice() - 0.5) * (s.walks ? 1.0 : 2.0);
      s.pace *= 0.6;
    } else {
      s.at = to;
    }
  } else if (there == 0u && s.walks) {
    // A stream doesn't stop an army: is its own land near on the other side?
    bool ford = s.wades;
    for (int k = 1; k <= 5; k++) {
      if (ownerAt(to + dir(s.way) * float(k)) == s.owner) ford = true;
    }
    if (ford) s.at = to;
    else s.way += (rank < 0.5 ? -1.0 : 1.0) * 0.9;
  } else {
    s.way += (rank < 0.5 ? -1.0 : 1.0) * (0.7 + dice());
    s.pace *= 0.5;
  }
  fragSoldier = packed(s);
}
