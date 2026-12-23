#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
precision highp isampler2D;

// One step of every soldier of the armies in view. Where the troops are and
// how many is the engine's business: soldiers are called up where a cell
// shows too few of them and leave where it shows too many. In between they
// walk the way their army goes, fall in behind each other, part before what
// they can't cross and come together behind it; at rest they mill about.
uniform highp usampler2D uSoldiers;
uniform usampler2D uTiles;
uniform usampler2D uField;
uniform isampler2D uWays;
uniform sampler2D uCensus;
uniform sampler2D uRolls;
uniform sampler2D uGround;
uniform sampler2D uCrowd;
uniform vec4 uWindow;  // tiles
uniform float uCell;
uniform float uTicks;  // how long this step is
uniform float uNow;    // ticks
uniform float uStepTicks; // ticks of a step of the field
uniform uint uTurn;
uniform float uShare;  // of the soldiers called for that there are
uniform float uTries;  // soldiers waiting, per cell in view
uniform bool uAtOnce;  // the view just changed: everybody in place
//#window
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

// Which of the cell's two armies is `owner`'s: 0, 1, or -1.
int slotOf(ivec2 c, uint owner) {
  ivec2 size = textureSize(uField, 0);
  if (c.x < 0 || c.y < 0 || c.x >= size.x || c.y >= size.y) return -1;
  uvec4 v = texelFetch(uField, c, 0);
  return v.r == owner ? 0 : v.b == owner ? 1 : -1;
}

// The way the army goes at `p`, tiles a tick.
vec2 wayAt(vec2 p, uint owner) {
  vec2 q = p / uCell - 0.5;
  ivec2 c0 = ivec2(floor(q));
  vec2 f = fract(q);
  vec2 sum = vec2(0.0);
  float all = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 o = ivec2(k & 1, k >> 1);
    int slot = slotOf(c0 + o, owner);
    if (slot < 0) continue;
    float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y);
    ivec4 v = texelFetch(uWays, c0 + o, 0);
    sum += w * vec2(slot == 0 ? v.rg : v.ba);
    all += w;
  }
  return all <= 0.0 ? vec2(0.0) : sum / all / 4096.0 * uCell / uStepTicks;
}

// How many soldiers of `owner` a cell shows, and how many it should.
vec2 muster(vec2 p, uint owner) {
  ivec2 c = ivec2(p / uCell);
  int slot = slotOf(c, owner);
  if (slot < 0) return vec2(0.0);
  vec2 are = texelFetch(uCensus, c, 0).rg;
  vec2 due = texelFetch(uRolls, c, 0).rg;
  float pixels = uCell / uBlock;
  return vec2(slot == 0 ? are.x : are.y, 0.0) * 255.0 +
    vec2(0.0, (slot == 0 ? due.x : due.y) * pixels * pixels * uShare);
}

vec2 dir(float a) {
  return vec2(cos(a), sin(a));
}

// How good it looks to go to `p`.
float lures(vec2 p, uint owner, float marching) {
  if (ownerAt(p) != owner) return -1.0;
  ivec2 b = blockOf(p);
  vec4 g = texelFetch(uGround, b, 0);
  float crowd = texelFetch(uCrowd, b, 0).r;
  // Tracks draw them, but not into the thick of it.
  float tracks = g.r * (1.0 - 0.7 * g.r);
  return tracks * mix(1.6, 2.2, marching) + 0.5 * g.g - g.b * mix(0.3, 1.2, marching)
    - 0.35 * min(1.0, 2.0 * crowd) * (1.0 - marching);
}

void callUp(inout Soldier s) {
  int looks = uAtOnce ? 8 : 2;
  for (int k = 0; k < looks; k++) {
    vec2 p = mix(uWindow.xy, uWindow.zw, vec2(dice(), dice()));
    uint owner = ownerAt(p);
    if (owner == 0u || owner > 4095u) continue;
    vec2 m = muster(p, owner);
    float missing = m.y - m.x;
    if (missing < 0.5) continue;
    // They come where the army is thickest in the cell.
    float thick = texelFetch(uGround, blockOf(p), 0).g;
    if (dice() > thick * 1.6 + 0.02) continue;
    float each = missing / max(1.0, uTries * float(looks) * 0.6);
    if (dice() > each * (uAtOnce ? 1.0 : 0.35)) continue;
    s.at = p;
    s.owner = owner;
    vec2 v = wayAt(p, owner);
    s.way = dot(v, v) > 0.0004 ? atan(v.y, v.x) : dice() * TURN;
    s.pace = 0.0;
    s.life = uAtOnce ? 1.0 : 0.02;
    s.gone = false;
    s.wades = false;
    return;
  }
}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  uvec4 was = texelFetch(uSoldiers, at, 0);
  Soldier s = soldierOf(was);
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

  // Too many for the troops that are there: some leave.
  vec2 m = muster(s.at, s.owner);
  float over = m.x - (m.y * 1.12 + 1.0);
  if (over > 0.0 && dice() < over / m.x * (uAtOnce ? 1.0 : 0.22 * uTicks)) {
    s.gone = true;
    if (uAtOnce) s.owner = 0u;
    fragSoldier = packed(s);
    return;
  }

  vec2 v = wayAt(s.at, s.owner);
  float fast = length(v);
  float marching = smoothstep(0.03, 0.16, fast);

  // The way of the army, then what it sees ahead.
  if (marching > 0.0) {
    float want = atan(v.y, v.x);
    float off = mod(want - s.way + 0.5 * TURN, TURN) - 0.5 * TURN;
    s.way += off * min(1.0, 0.45 * uTicks * marching);
  }
  float far = mix(3.0, 6.0, marching) * uBlock;
  float wide = 0.7;
  float ahead = lures(s.at + dir(s.way) * far, s.owner, marching);
  float left = lures(s.at + dir(s.way - wide) * far, s.owner, marching);
  float right = lures(s.at + dir(s.way + wide) * far, s.owner, marching);
  float bend = 0.0;
  if (ahead < left || ahead < right) {
    bend = left > right ? -1.0 : right > left ? 1.0 : (dice() < 0.5 ? -1.0 : 1.0);
  }
  s.way += (bend * mix(0.5, 0.4, marching) + (dice() - 0.5) * mix(0.9, 0.35, marching)) * min(1.5, uTicks);

  // Each at its own pace, and not always the same: they string out, and
  // catch up.
  float gait = 0.95 + 0.4 * sin(uNow * (0.05 + 0.06 * rank) + rank * 40.0);
  float still = uBlock * 0.16 * max(0.0, 0.6 + 0.9 * sin(uNow * 0.021 + rank * 90.0));
  float pace = max(still, fast * gait);
  s.pace += (pace - s.pace) * min(1.0, 0.5 * uTicks);
  vec2 to = s.at + dir(s.way) * s.pace * uTicks;

  uint there = ownerAt(to);
  if (there == s.owner) {
    ivec2 b0 = blockOf(s.at);
    ivec2 b1 = blockOf(to);
    // Not on another's feet, when there is room elsewhere.
    if (b0 != b1 && texelFetch(uCrowd, b1, 0).r > 0.3 && dice() < 0.55) {
      s.way += (dice() - 0.5) * 2.0;
      s.pace *= 0.6;
    } else {
      s.at = to;
    }
  } else if (there == 0u && marching > 0.3) {
    // A stream doesn't stop an army: is its own land near on the other side?
    bool ford = false;
    for (int k = 1; k <= 5; k++) {
      if (ownerAt(to + dir(s.way) * float(k)) == s.owner) ford = true;
    }
    if (ford || s.wades) s.at = to;
    else s.way += (rank < 0.5 ? -1.0 : 1.0) * 0.9;
  } else {
    s.way += (rank < 0.5 ? -1.0 : 1.0) * (0.7 + dice());
    s.pace *= 0.5;
  }
  fragSoldier = packed(s);
}
