#version 300 es
precision highp float;

// The animals: one quad each, its feet on the map. Everything it does in a
// scene (places/Beasts.ts) is worked out here, from the time alone.

layout(location = 0) in vec2 aPos;
// From where to where, atlas pixels
layout(location = 1) in vec4 aWay;
// When it sets off, pixels a second, when it begins what it does there, and
// when that is over
layout(location = 2) in vec4 aTime;
// Its row in the table, what it does + 8 if it runs + 16 if it looks left +
// 32 * how many eighths of a round, its coat, its seed 0..255 + 256 * ten
// times the zoom it shows from
layout(location = 3) in vec4 aLooks;
// Half the width and the depth of its rounds, when it comes, when it goes
// (0 never)
layout(location = 4) in vec4 aMore;

uniform mat3 uCamera;
uniform float uNow;        // seconds
uniform float uZoom;       // screen pixels a tile
uniform bool uStill;       // no motion wanted
uniform vec2 uMapSize;
uniform sampler2D uTable;  // 2 texels a row: x y w h / foot x y, pixels a step
                           // (less than nothing: it hops), a stride
uniform int uSunMode;      // as in standing.vert.glsl
uniform vec2 uSun;
uniform float uNightAmbient;
uniform float uAmbient;

out vec2 vAt;              // atlas pixels
flat out vec4 vCell;       // x0 y0 x1 y1 of its picture
flat out int vCoat;
flat out float vShow;
flat out float vDay;       // 1 day, 0 night

const float PI = 3.14159265;

// places/Beasts.ts: Act
const int STAND = 0;
const int GRAZE = 1;
const int DRINK = 2;
const int LIE = 3;
const int SLEEP = 4;
const int PUSH = 5;
const int LOOP = 6;
const int FALL = 7;

int beat(float t, int n) {
  return uStill ? 0 : int(mod(floor(t), float(n)));
}

void main() {
  float seed = mod(aLooks.w, 256.0);
  float least = floor(aLooks.w / 256.0) / 10.0;
  float come = clamp((uNow - aMore.z) / FADES, 0.0, 1.0);
  float go = aMore.w > 0.0 ? clamp((uNow - aMore.w) / FADES, 0.0, 1.0) : 0.0;
  vShow = come * (1.0 - go) * smoothstep(least * 0.94, least * 1.04, uZoom);
  if (vShow <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }

  int row = int(aLooks.x + 0.5);
  vec4 cell = texelFetch(uTable, ivec2(0, row), 0);
  vec4 more = texelFetch(uTable, ivec2(1, row), 0);
  int does = int(aLooks.y + 0.5);
  int act = does & 7;
  bool runs = (does & 8) != 0;
  bool left = (does & 16) != 0;
  float turns = float(does >> 5) / float(EIGHTHS);

  vec2 way = aWay.zw - aWay.xy;
  float far = length(way);
  float went = max(0.0, uNow - aTime.x) * aTime.y;
  vec2 at = aWay.zw;
  float t = uNow - aTime.z;
  float over = aTime.w - uNow;
  // Its tail, now and then.
  int frame = AT_STAND + (fract(uNow * 0.31 + seed * 0.173) < 0.12 ? beat(1.0, 2) : 0);
  if (went < far) {
    float gone = went;
    if (more.z < 0.0 && !runs) {
      // Up and down again, then it gathers itself.
      float hop = went / (-4.0 * more.z);
      gone = min(far, (floor(hop) + min(1.0, fract(hop) / 0.75)) * -4.0 * more.z);
    }
    at = aWay.xy + way * gone / far;
    if (abs(way.x) >= 1.0) left = way.x < 0.0;
    if (went > 0.0) {
      frame = runs ? AT_RUN + beat(went / more.w, 4) : AT_WALK + beat(went / abs(more.z), 4);
    }
  } else if (act == GRAZE) {
    // It looks up from time to time.
    bool up = fract(t * 0.12 + seed * 0.0131) > 0.84;
    if (!up || uStill) frame = AT_GRAZE + beat(uNow * 2.2 + seed * 0.37, 2);
  } else if (act == DRINK) {
    frame = AT_DRINK + beat(uNow * 1.9 + seed * 0.37, 2);
  } else if (act == LIE || act == SLEEP) {
    frame = AT_LIE + (act == SLEEP ? 1 : 0);
  } else if (act == FALL) {
    frame = t < FALLS && !uStill ? AT_FALL : AT_DEAD;
  } else if (act == PUSH && t > 0.0 && over > 0.0) {
    // A step back, head against head, then they lean on each other.
    float c = mod(t, 3.0);
    float back = c < 0.8 ? floor(3.0 * sin(c / 0.8 * PI) + 0.5) : 0.0;
    float slide = floor(2.0 * sin(t * 1.3) * min(1.0, over) + 0.5);
    at.x += slide + (left ? back : -back);
    frame = AT_PUSH + beat(t * 2.6, 2);
  } else if (act == LOOP && t > 0.0) {
    float a = 2.0 * PI * turns * min(1.0, t / (aTime.w - aTime.z));
    at += aMore.xy * vec2(sin(a), 1.0 - cos(a));
    left = aMore.x * cos(a) < 0.0;
    if (over > 0.0) frame = AT_RUN + beat(t * aTime.y / more.w, 4);
  }
  at = floor(at + 0.5);

  vec2 corner = vec2(cell.x + float(frame) * cell.z, cell.y + (left ? cell.w : 0.0));
  vCell = vec4(corner, corner + cell.zw);
  vAt = corner + aPos * cell.zw;
  vCoat = int(aLooks.z + 0.5);

  float level = clamp((uAmbient - uNightAmbient) / (1.0 - uNightAmbient), 0.0, 1.0);
  if (uSunMode == 1) {
    vec2 w = at / float(PX) / uMapSize;
    float lon = w.x * 2.0 * PI - PI;
    float lat = (0.5 - w.y) * PI;
    float cosZ = sin(lat) * sin(uSun.y) + cos(lat) * cos(uSun.y) * cos(lon - uSun.x);
    level = floor(clamp((cosZ + 0.32) / 0.24, 0.0, 1.0) * 5.0 + 0.5) / 5.0;
  }
  vDay = level;

  vec2 world = (at - more.xy + aPos * cell.zw) / float(PX);
  vec3 clip = uCamera * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
