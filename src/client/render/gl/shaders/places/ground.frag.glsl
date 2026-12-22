#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D uTiles;

in vec2 vAt;
flat in vec4 vRect;
flat in float vKind;
flat in uint vOwner;
flat in float vSeed;
flat in float vOpen;
out vec4 fragColor;

float dice(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed * 0.317) * 43758.5453);
}

const vec3 ROAD = vec3(0.47, 0.44, 0.47);
const vec3 LANE = vec3(0.86, 0.80, 0.66);
const vec3 KERB = vec3(0.76, 0.71, 0.66);
const vec3 LAWN = vec3(0.50, 0.63, 0.33);
const vec3 GARDEN = vec3(0.60, 0.66, 0.38);
const vec3 PAVED = vec3(0.70, 0.66, 0.62);

void main() {
  vec2 px = floor(vAt) + 0.5;
  ivec2 t = ivec2(floor(px / float(PX)));
  uint owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  if (owner == 0u || (vOwner != 0u && owner != vOwner)) discard;
  vec2 at = px - vRect.xy;              // from the block's corner
  vec2 to = min(at, vRect.zw - at);     // to its nearest edges
  float rim = min(to.x, to.y);
  int kind = int(vKind + 0.5);
  float h = dice(px);
  vec4 c;
  if (kind == 4) {
    // The square: pale slabs in rings, a kerb.
    vec2 q = abs(px - vRect.xy - vRect.zw * 0.5);
    bool line = mod(floor(max(q.x, q.y * 1.3)), 4.0) < 1.0;
    c = vec4(line ? PAVED * 1.12 : PAVED * 1.02 - h * 0.03, 1.0);
    if (rim < 1.0) c.rgb = KERB * 0.82;
  } else if (rim < 2.0) {
    // Half a street. Out of town it is a track.
    bool along = to.x < to.y;
    float s = along ? at.y : at.x;
    c = kind == 0 ? vec4(0.72, 0.62, 0.45, 0.75) : vec4(ROAD, 0.95);
    if (kind == 2 && rim < 1.0 && mod(floor(s), 4.0) < 2.0) c.rgb = mix(ROAD, LANE, 0.55);
    if (kind > 0) c.rgb -= h * 0.03;
  } else if (kind == 0) {
    c = vec4(GARDEN - step(0.8, h) * 0.05, 0.55);
    // Hedges between the gardens.
    if (rim < 3.0 && h > 0.45) c = vec4(0.32, 0.45, 0.24, 0.8);
  } else if (kind == 1) {
    c = vec4(rim < 3.0 ? KERB : mix(LAWN, PAVED, step(0.5, dice(floor(px / 5.0)))) - h * 0.04, 0.9);
  } else if (kind == 2) {
    c = vec4(rim < 3.0 ? KERB : PAVED - h * 0.03, 0.95);
  } else {
    // A park, its paths crossing in the middle.
    vec2 q = abs(at - vRect.zw * 0.5);
    bool path = min(q.x, q.y) < 1.0 || abs(length(q) - 6.5) < 0.8;
    c = vec4(path ? vec3(0.85, 0.77, 0.58) : LAWN - step(0.7, h) * 0.05, 0.95);
  }
  // Laid from the middle outward.
  vec2 q = abs(at / vRect.zw - 0.5) * 2.0;
  if (max(q.x, q.y) > vOpen + 0.02) discard;
  fragColor = c;
}
