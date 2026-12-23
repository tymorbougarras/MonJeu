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
uniform vec4 uWindow;  // tiles
uniform float uCell;
uniform float uTicks;  // how long this step is
uniform uint uTurn;
uniform float uShare;  // of the soldiers called for that there are
uniform float uRanks;  // whether those who stand are seen one by one (0, 1)
uniform float uTries;  // soldiers waiting, per cell in view
uniform bool uAtOnce;  // the view just changed: everybody in place
//#window
//#standing
//#body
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
// that stand (x) and those that walk (y); the way of these; and how much of
// the army's land there those who stand cover.
struct Cell {
  vec2 are;
  vec2 due;
  vec2 way;
  float full;
};

Cell cellOf(ivec2 c, uint owner) {
  Cell r = Cell(vec2(0.0), vec2(0.0), vec2(0.0), 0.0);
  ivec2 size = textureSize(uStanding, 0);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return r;
  uvec4 st = texelFetch(uStanding, c, 0);
  bool a = st.r == owner;
  if (!a && st.b != owner) return r;
  uvec4 wk = texelFetch(uWalking, c, 0);
  vec4 n = texelFetch(uCensus, c, 0) * 255.0;
  r.are = a ? n.rg : n.ba;
  vec2 land = texelFetch(uShares, c, 0).rg;
  float pixels = uCell * uCell / (uBlock * uBlock);
  r.full = float(COVER) * pow(amount(a ? st.g : st.a), float(COVER_BEND)) * uShare * uRanks;
  r.due = vec2(r.full * (a ? land.r : land.g), amount(a ? wk.r : wk.b) * uShare) * pixels;
  uint way = a ? wk.g : wk.a;
  r.way = dir(float(way >> 8u) / 256.0 * TURN) * float(way & 255u) / 255.0 * float(FASTEST);
  return r;
}

// Whether any of that army is in a cell.
bool hasArmy(ivec2 c, uint owner) {
  uvec4 st = texelFetch(uStanding, c, 0);
  return st.r == owner || st.b == owner;
}

// Where `way` goes; anywhere for those who wait.
float headingOf(vec2 way) {
  return dot(way, way) > 0.0 ? atan(way.y, way.x) : dice() * TURN;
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

// How good it looks to those who walk to go to `p`: they fall in behind each
// other, and round what is steep.
float lures(vec2 p, uint owner) {
  if (ownerAt(p) != owner) return -1.0;
  vec4 g = texelFetch(uGround, blockOf(p), 0);
  return 2.4 * g.r * (1.0 - 1.5 * g.r) - 1.4 * g.b;
}

// Whether `p` is in one of the ranks an army draws up in along the border: 1,
// or 0 between two of them. Less and less (`strict`) as it is further back.
float rankAt(vec2 p, out float far, out float strict) {
  vec4 front = texelFetch(uFront, blockOf(p), 0);
  far = front.a > 0.5 ? length(front.rg * 255.0 - 128.0) : 1e3;
  strict = 1.0 - smoothstep(6.0, 26.0, far);
  float bent = far + 1.6 * texture(uDrift, p / 19.0).g;
  return fract(bent / 3.0) < 0.62 ? 1.0 : 0.0;
}

// How much of a soldier is on that pixel.
float menOn(ivec2 b) {
  return dot(texelFetch(uCrowd, b & uRound, 0), vec4(1.0));
}

// How good a place `p` is to stand at: not taken, in the rank, and as long as
// they are few, with room around. `self`: the soldier's own pixel.
float suits(vec2 p, uint owner, float full, ivec2 self) {
  if (ownerAt(p) != owner) return -9.0;
  ivec2 b = blockOf(p);
  float far, strict;
  float rank = rankAt(p, far, strict);
  float taken = b == self ? 0.0 : step(0.2, menOn(b));
  float near = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 n = b + (k < 2 ? ivec2(k * 2 - 1, 0) : ivec2(0, k * 2 - 5));
    if ((n & uRound) != self) near += step(0.2, menOn(n));
  }
  float sparse = 1.0 - smoothstep(0.2, 0.6, full);
  return rank * strict - 3.0 * taken - 0.45 * sparse * near - 0.012 * min(far, 60.0);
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
      // In the ranks first, and more of them on the side of the enemy.
      float far, strict;
      float rank = rankAt(p, far, strict);
      if (dice() < strict * (1.0 - rank) * 0.7) continue;
      if (dice() < 0.5 * smoothstep(4.0, 34.0, far) && far < 100.0) continue;
    }
    float each = m / max(1.0, uTries * float(looks) * 0.6);
    if (dice() > each * (uAtOnce ? 1.0 : 0.35)) continue;
    s.at = p;
    s.owner = owner;
    s.way = s.walks ? headingOf(here.way) : dice() * TURN;
    s.pace = s.walks ? length(here.way) : 0.0;
    s.life = uAtOnce ? 1.0 : 0.02;
    s.gone = false;
    s.wades = false;
    return;
  }
}

// Those who stand look for a better place next to them, a step at a time.
void settle(inout Soldier s, float full) {
  ivec2 self = blockOf(s.at);
  bool two = menOn(self) > 0.7;
  if (!two && !uAtOnce && dice() > 0.3 * uTicks) return;
  float best = suits(s.at, s.owner, full, self) + 0.12 - (two ? 2.0 : 0.0);
  float a = dice() * TURN;
  vec2 to = s.at;
  for (int k = 0; k < 4; k++) {
    vec2 p = s.at + dir(a + float(k) * 0.25 * TURN) * uBlock * (1.0 + 0.8 * dice());
    float v = suits(p, s.owner, full, self);
    if (v <= best) continue;
    best = v;
    to = p;
  }
  s.at = to;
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

  if (!hasArmy(ivec2(s.at / uCell), s.owner)) {
    // None of his is left there: no soldier stays behind.
    s.gone = true;
    if (uAtOnce) s.owner = 0u;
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
      if (s.walks) s.way = headingOf(a.c.way) + (dice() - 0.5);
    } else {
      // Too many for the troops that are there. They don't fall one here and
      // one there: holes open.
      float hole = uAtOnce ? 1.0 : 2.4 * (1.0 - smoothstep(0.2, 0.7, shapes(s.at)));
      if (dice() < (mine - max(0.0, other)) / count * hole * (uAtOnce ? 1.0 : 0.25 * uTicks)) {
        s.gone = true;
        if (uAtOnce) s.owner = 0u;
        fragSoldier = packed(s);
        return;
      }
    }
  }

  Fight fight = Fight(vec2(0.0), 0.0, 0.0, 0.0);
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
  if (s.walks) {
    float far = 6.0 * uBlock;
    const float WIDE = 0.7;
    float ahead = lures(s.at + dir(s.way) * far, s.owner);
    float left = lures(s.at + dir(s.way - WIDE) * far, s.owner);
    float right = lures(s.at + dir(s.way + WIDE) * far, s.owner);
    float bend = 0.0;
    if (ahead < left || ahead < right) {
      bend = left > right ? -1.0 : right > left ? 1.0 : (dice() < 0.5 ? -1.0 : 1.0);
    }
    s.way += (bend * 0.45 + (dice() - 0.5) * 0.35) * min(1.5, uTicks);
  } else {
    s.way += (dice() - 0.5) * 0.9 * min(1.5, uTicks);
  }

  // Each at its own pace, and not always the same: they string out, and
  // catch up.
  float pace;
  if (s.walks) {
    float gait = 0.95 + 0.4 * sin(uNow * (0.05 + 0.06 * rank) + rank * 40.0);
    float ahead = dot(a.pull.zw, dir(s.way));
    pace = length(a.c.way) * (gait + 0.35 * clamp(ahead, -1.0, 1.0));
  } else {
    // At rest most stand still, and some take a few steps.
    float idle = smoothstep(0.9, 1.0, sin(uNow * 0.03 + rank * 90.0));
    pace = uBlock * (0.3 * idle + 0.7 * clamp(length(want) - 0.12, 0.0, 0.6));
    if (length(want) < 0.3) settle(s, a.c.full);
  }
  s.pace += (pace - s.pace) * min(1.0, 0.5 * uTicks);
  vec2 to = s.at + dir(s.way) * s.pace * uTicks;

  uint there = ownerAt(to);
  if (there == s.owner) {
    ivec2 b1 = blockOf(to);
    // Not on another's feet, when there is room elsewhere.
    if (blockOf(s.at) != b1 && menOn(b1) > 0.3 && dice() < (s.walks ? 0.55 : 0.97)) {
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
