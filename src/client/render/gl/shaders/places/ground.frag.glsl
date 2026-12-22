#version 300 es
precision highp float;
precision highp usampler2D;

uniform usampler2D uTiles;
uniform sampler2D uPaints;    // materials across, styles down

in vec2 vAt;
flat in vec4 vRect;
flat in int vKind;
flat in int vDress;
flat in float vWide;
flat in ivec2 vPaint;
flat in uint vOwner;
flat in float vSeed;
flat in float vOpen;
out vec4 fragColor;

const int YARD = 0;
const int PLAZA = 1;
const int DOWN = 2;
const int UP = 3;
const int RUNWAY = 4;
const int PIER = 5;
const int RUBBLE = 10;

float dice(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float cloud(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(dice(i), dice(i + vec2(1, 0)), f.x),
             mix(dice(i + vec2(0, 1)), dice(i + vec2(1, 1)), f.x), f.y);
}
vec3 paint(int m) {
  return texelFetch(uPaints, ivec2(m, vPaint.y), 0).rgb;
}
// Every other pixel, then every fourth: how pixel art fades.
float sieve(vec2 px) {
  vec2 q = mod(floor(px), 2.0);
  return q.x == q.y ? (q.x < 0.5 ? 0.2 : 0.4) : 0.8;
}

vec4 yard(vec2 px, float strong) {
  // Soft all round, never the same twice, with no edge that shows.
  vec2 q = (px - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5);
  float d = length(q) + (cloud(px * 0.19 + vSeed) - 0.5) * 0.7;
  float a = (1.0 - d) * 2.4;
  if (a < sieve(px)) discard;
  vec3 c = paint(vPaint.x);
  c *= 0.97 + 0.08 * step(0.72, dice(floor(px) + vSeed)) - 0.06 * step(0.8, cloud(px * 0.5));
  return vec4(c, strong * min(1.0, 0.65 + a * 0.4));
}

vec4 street(vec2 px, float blur) {
  // From corner to corner of the rectangle, 4 pixels in.
  vec2 a = vKind == DOWN ? vRect.xy + 4.0 : vec2(vRect.x + 4.0, vRect.y + vRect.w - 4.0);
  vec2 b = vKind == DOWN ? vRect.xy + vRect.zw - 4.0 : vec2(vRect.x + vRect.z - 4.0, vRect.y + 4.0);
  vec2 ab = b - a;
  float len = max(length(ab), 0.01);
  float t = clamp(dot(px - a, ab) / (len * len), 0.0, 1.0);
  float d = distance(px, a + ab * t);
  float half_ = max(vWide * 0.5, 0.72);
  float in_ = blur > 0.8 ? clamp((half_ - d) / blur + 0.5, 0.0, 1.0) : step(d, half_);
  vec3 c = paint(vPaint.x);
  if (vDress == 2) {
    // A canal between its quays.
    float quay = half_ + 1.0;
    float all = blur > 0.8 ? clamp((quay - d) / blur + 0.5, 0.0, 1.0) : step(d, quay);
    if (all <= 0.0) discard;
    float glint = step(0.86, dice(floor(px * vec2(0.5, 1.0))));
    return vec4(mix(paint(M_STONE) * 0.9, c + glint * 0.14, in_), all);
  }
  if (in_ <= 0.0) discard;
  if (vDress == 3) {
    // Two ruts and the grass between them.
    float rut = step(0.55, d);
    return vec4(c * (0.86 + 0.06 * dice(floor(px))), in_ * mix(0.35, 0.85, rut));
  }
  c *= 0.96 + 0.06 * dice(floor(px));
  if (vDress == 1 && d < 0.6 && mod(floor(t * len + vSeed), 6.0) < 3.0) {
    c = mix(c, vec3(1.0, 0.95, 0.82), 0.7);
  }
  return vec4(c, in_ * (vWide > 1.5 ? 0.9 : 0.75));
}

vec4 plaza(vec2 px) {
  vec2 q = (px - vRect.xy - vRect.zw * 0.5) / (vRect.zw * 0.5);
  float d = pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0), 1.0 / 3.0);
  if (d + (cloud(px * 0.4 + vSeed) - 0.5) * 0.16 > 1.0) discard;
  vec3 c = paint(vPaint.x);
  vec2 slab = mod(floor(px), 4.0);
  c *= 1.03 - 0.05 * step(slab.x * slab.y, 0.5) - 0.12 * step(0.9, d);
  return vec4(c, 0.85);
}

vec4 rubble(vec2 px) {
  vec4 c = yard(px, 0.75);
  float h = dice(floor(px) + vSeed);
  c.rgb = mix(c.rgb * 0.62, vec3(0.2, 0.16, 0.18), step(0.55, h));
  if (h > 0.9) c.rgb = vec3(0.66, 0.6, 0.56);
  return c;
}

vec4 runway(vec2 px) {
  vec2 at = px - vRect.xy;
  vec2 to = min(at, vRect.zw - at);
  bool across = vRect.z > vRect.w;
  float along = across ? at.x : at.y;
  float len = across ? vRect.z : vRect.w;
  float side = across ? at.y - vRect.w * 0.5 : at.x - vRect.z * 0.5;
  float width = across ? vRect.w : vRect.z;
  float end = min(along, len - along);
  vec3 c = paint(vPaint.x) * (0.92 + 0.05 * dice(floor(px)));
  if (min(to.x, to.y) < 1.0) return vec4(c * 0.8, 0.95);
  if (end > 3.0 && end < 8.0) {
    // The threshold: a row of white bars.
    if (mod(floor(side + 16.0), 2.0) < 1.0 && abs(side) < width * 0.5 - 2.0) c = vec3(0.97, 0.95, 0.9);
  } else if (abs(side) < 0.6 && end > 11.0 && mod(floor(along), 8.0) < 5.0) {
    c = vec3(0.97, 0.95, 0.9);
  }
  return vec4(c, 0.97);
}

vec4 pier(vec2 px) {
  vec2 at = px - vRect.xy;
  bool across = vRect.z > vRect.w;
  float along = across ? at.x : at.y;
  vec2 to = min(at, vRect.zw - at);
  vec3 c = paint(vPaint.x);
  c *= mod(floor(along), 3.0) < 1.0 ? 0.8 : 1.0;
  if (min(to.x, to.y) < 1.0) c *= 0.74;
  return vec4(c, 1.0);
}

// A patchwork of fields that no two farms share: the land is cut in uneven
// pieces that stay where they are whichever farm works them; a farm has all
// those whose middle is near enough.
vec4 field(vec2 px, float blur) {
  vec2 middle = vRect.xy + vRect.zw * 0.5;
  float reach = vRect.z * 0.5;
  bool wood = vKind == 9;
  float size = wood ? 5.5 : 26.0;
  vec2 p = px / size;
  vec2 cell = floor(p);
  float first = 9.0, second = 9.0;
  vec2 mine = vec2(0.0), heart = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(i, j);
      vec2 o = c + 0.2 + 0.6 * vec2(dice(c), dice(c + 41.7));
      // Long strips rather than round cells.
      vec2 q = p - o;
      float d = wood ? length(q) : abs(q.x) * 0.8 + abs(q.y);
      if (d < first) { second = first; first = d; mine = c; heart = o; }
      else if (d < second) second = d;
    }
  }
  vec2 off = (heart * size - middle) / reach;
  float far = length(off) + (dice(mine + 7.0) - 0.5) * 0.35;
  if (far > 0.86) discard;
  float edge = (second - first) * size;
  float kind = dice(mine + 13.0);
  if (wood) {
    // The crowns of a wood seen from above, lit from the north west.
    vec2 q = (px - heart * size) / size;
    if (first > 0.62 || kind < 0.12) discard;
    float light = 0.5 - q.x * 0.55 - q.y * 0.65;
    vec3 c = paint(kind < 0.6 ? M_LEAF2 : M_LEAF);
    c *= light > 0.72 ? 1.22 : light > 0.4 ? 1.0 : 0.72;
    return vec4(c, 0.95);
  }
  if (edge < 1.4) {
    // A hedge, with gaps.
    if (dice(floor(px * 0.5)) < 0.35) discard;
    return vec4(paint(M_LEAF2) * 1.05, 0.7);
  }
  vec3 c;
  float a = 0.62;
  float way = dice(mine + 29.0) * 3.14159;
  float across = dot(px, vec2(cos(way), sin(way)));
  float furrow = blur > 0.8 ? 0.5 : step(1.5, mod(floor(across), 3.0));
  if (vKind == 7) {
    c = mix(paint(M_CROP), paint(M_HAY), step(0.55, kind));
    c *= 0.94 + 0.1 * furrow;
  } else if (vKind == 8) {
    // Bushes in rows on bare earth.
    float bush = blur > 0.8 ? 0.55 : step(1.5, mod(floor(across), 4.0)) * step(0.25, dice(floor(px)));
    c = mix(paint(M_SOIL), paint(kind < 0.5 ? M_LEAF : M_LEAF2), bush);
  } else if (kind < 0.3) {
    c = paint(M_CROP) * (0.94 + 0.1 * furrow);
  } else if (kind < 0.5) {
    c = paint(M_SOIL) * (0.88 + 0.14 * furrow);
  } else if (kind < 0.8) {
    c = mix(paint(M_GRASS), paint(M_LEAF), 0.45) * (0.94 + 0.1 * furrow);
  } else {
    c = paint(M_GRASS) * (1.0 + 0.05 * dice(floor(px)));
    a = 0.5;
  }
  return vec4(c, a);
}

void main() {
  float blur = max(fwidth(vAt.x), fwidth(vAt.y));
  vec2 px = blur > 0.8 ? vAt : floor(vAt) + 0.5;
  ivec2 t = ivec2(floor(px / float(PX)));
  uint owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  if (vKind != PIER) {
    if (owner == 0u || (vOwner != 0u && owner != vOwner)) discard;
  }
  vec4 c;
  if (vKind == YARD) c = yard(px, 0.5);
  else if (vKind == PLAZA) c = plaza(px);
  else if (vKind == DOWN || vKind == UP) c = street(px, blur);
  else if (vKind == RUNWAY) c = runway(px);
  else if (vKind == PIER) c = pier(px);
  else if (vKind == RUBBLE) c = rubble(px);
  else c = field(px, blur);
  fragColor = vec4(c.rgb, c.a * vOpen);
}
