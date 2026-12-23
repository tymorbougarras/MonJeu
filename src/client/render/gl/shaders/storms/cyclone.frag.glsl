#version 300 es
precision highp float;
precision highp int;

// A hurricane from above: arms of cloud heads that wind round a clear eye,
// their shade on the map, and rain in their lee. Without an eye, a storm at
// sea: a grey bank that comes on, its dark foot, rain behind it and white
// crests on the water around.

#include_storm

uniform float uTurn;  // the way it turns: 1 in the north, -1 in the south
uniform float uEye;   // 1 a hurricane, 0 a storm at sea
uniform vec3 uFlash;  // lightning in the clouds: from the middle, how strong

out vec4 fragColor;

// From a cloud to its shade on the map, tiles: away from the light.
const vec2 SHADE = vec2(4.0, 5.0);

mat2 own;      // from the map to the storm's own frame
float bulge;   // how much each cloud head stands out
// Of the place last asked for, by arms() or comma():
mat2 grain;    // from the map to the picture of clouds
float slope;   // how much more room there is here than towards the light
float behind;  // how far behind the front of a storm at sea, radii

// Cosine and sine, near enough and cheap.
vec2 circle(float turns) {
  vec2 x = fract(vec2(turns + 0.25, turns)) * 2.0 - 1.0;
  vec2 y = 4.0 * x * (abs(x) - 1.0);
  return y * (0.775 + 0.225 * abs(y));
}

// How much room there is for cloud, about 0..1: a ring and two arms.
float arms(vec2 at) {
  vec2 p = own * at;
  float rr = max(dot(p, p), 0.01);
  float r = sqrt(rr) / uRadius;
  // How far round the arms have gone at that distance, radians.
  float wind = 3.2 - 4.0 / (r + 0.35);
  // Two arms: twice the angle, had without working out the angle.
  vec2 a = vec2(p.x * p.x - p.y * p.y, 2.0 * p.x * p.y) / rr;
  vec2 w = circle(wind / 3.14159);
  a = vec2(a.x * w.x + a.y * w.y, a.y * w.x - a.x * w.y);
  float arm = 0.42 + 0.58 * a.x;
  // Between them, further out, short thin bands: three times as many.
  float band = a.x * (3.0 - 4.0 * a.x * a.x);
  band = smoothstep(0.1, 1.0, band) * smoothstep(0.5, 0.75, r) * 0.45;
  float ring = 1.0 - smoothstep(0.18, 0.38, r);
  float rim = smoothstep(0.5, 1.2, r);
  float eye = 1.0 - smoothstep(0.08, 0.19, r);
  // The slope of the arms, and of the eye's wall and the rim.
  vec2 s = own * SHADE;
  float outward = dot(p, s) / (r * uRadius * uRadius);
  float round_ = (p.x * s.y - p.y * s.x) / rr;
  float winds = 4.0 / ((r + 0.35) * (r + 0.35));
  slope = 1.16 * a.y * (winds * outward - round_) * (1.0 - ring);
  slope += (eye * 8.0 - rim) * outward;
  // The heads are a little drawn out along the arms.
  float t = wind * 0.14;
  float c = 1.0 - t * t * 0.5;
  float n = t - t * t * t * 0.16;
  grain = mat2(c, -n, n, c) * own / 52.0;
  return mix(max(arm, band), 1.0, ring) - rim * 0.72 - max(r - 1.0, 0.0) * 4.2 - eye * 1.3;
}

// The same for a storm at sea, a comma: a heavy head, a tail that trails.
float comma(vec2 at) {
  vec2 p = own * at / uRadius;
  float bent = (uSeed - 0.5) * 0.4;
  behind = FRONT - (0.75 * p.y + bent) * p.y - p.x;
  float wide = 0.16 + 0.34 * clamp(0.64 - p.y * 0.9, 0.0, 1.0);
  float thin = 1.0 / wide;
  float aside = behind * thin - 1.0;
  vec2 s = own * SHADE / uRadius;
  slope = clamp(aside * 2.5, -1.0, 1.0) * ((1.5 * p.y + bent) * s.y + s.x) * thin * 0.9;
  grain = own / 88.0;
  return 0.9 - abs(aside) * 0.9 - max(p.y - 0.25, 0.0) * 0.45 - smoothstep(0.8, 1.2, dot(p, p));
}

float room(vec2 at) {
  float weak = 1.0 - uStrength;
  return (uEye > 0.5 ? arms(at) : comma(at)) - weak * weak;
}

// The clouds of a storm at sea come on a little faster than itself.
vec4 heads(vec2 at) {
  return stuff(grain * at - vec2(uTime * 0.02 * (1.0 - uEye), 0.0), 1.0);
}

// Cloud where it is above 0. Short of room, only the tops are left: puffs.
float thick(float space, vec4 n) {
  return space * 1.2 + (n.g - 0.5) * 1.15 * bulge + n.r * 0.6 - 0.74;
}

// Five shades, `t` from 0 to 5.
vec3 shades(float t) {
  float i = clamp(floor(t), 0.0, 4.0) / 4.0;
  if (uEye > 0.5) return mix(vec3(0.52, 0.58, 0.68), vec3(1.0, 0.985, 0.95), i);
  return mix(vec3(0.29, 0.33, 0.40), vec3(0.72, 0.74, 0.76), i);
}

// One drop to a cell, driven by the wind, that ends in a small splash: how
// opaque. `q` in the map's drawn pixels, `much` 0..1.
float drop(ivec2 q, float much) {
  int column = q.x >> 3;
  q.y += column * 5;
  ivec2 cell = ivec2(column, q.y >> 3);
  vec2 way = vec2(uWay.x * 0.8, 1.0);
  if (uEye > 0.5) {
    // Round the eye.
    vec2 from = vec2(cell * 8 - ivec2(0, column * 5) + 4) * uPixel - uMiddle;
    way = vec2(from.y, -0.5 * from.x) * uTurn / (length(from) + 0.01) + vec2(0.0, 1.0);
  }
  // `path`: one pixel further, along the way it falls the most.
  vec2 path = way / max(abs(way.x), abs(way.y));
  vec2 span = path * 7.0;
  float aside = float((cell.x * 5 + cell.y * 3) & 7) / 7.0;
  vec2 d = vec2(q & 7) - floor(max(-span, 0.0) + (7.0 - abs(span)) * aside + 0.5);
  float along = abs(path.x) > abs(path.y) ? d.x * path.x : d.y * path.y;
  bool falls = along >= 0.0 && all(equal(d, floor(path * along + 0.5)));
  vec2 foot = d - floor(span + 0.5);
  bool crown = foot.y == -1.0 && abs(foot.x) == 1.0;
  // Most pixels are done here, before any dice.
  if (!falls && !crown) return 0.0;
  float h = hash(cell);
  float life = uTime * (1.2 + 0.5 * h) + h * 23.0;
  int turn = int(floor(life));
  life -= float(turn);
  if (hash(cell * 3 + ivec2(turn * 7, turn * 13)) > much) return 0.0;
  if (life < 0.75) {
    float head = floor(life * 10.7);
    float tail = head - (uPixel > 1.5 ? 3.0 : 6.0);
    if (!falls || along > head || along <= tail) return 0.0;
    return along == head ? 0.68 : 0.5;
  }
  bool splash = life < 0.85 ? foot == vec2(0.0) : crown && life < 0.95;
  return splash ? 0.6 : 0.0;
}

// A short white dash on the water that grows and goes, one to a cell: how
// opaque. They go by companies.
float crest(ivec2 q, float much) {
  int row = q.y >> 3;
  q.x += row * 7;
  ivec2 cell = ivec2(q.x >> 4, row);
  int below = (q.y & 7) - ((cell.x * 3 + row * 5) & 7);
  if (below != 0 && below != 1) return 0.0;
  if (hash(cell >> ivec2(1, 2)) > 0.7) return 0.0;
  float h = hash(cell + 77);
  float life = uTime * (0.4 + 0.3 * h) + h * 19.0;
  int turn = int(floor(life));
  life -= float(turn);
  float die = hash(cell * 7 + ivec2(turn * 3, turn * 11));
  if (die > much) return 0.0;
  int aside = (q.x & 15) - 4 - int(fract(die * 91.0) * 8.0);
  int arm = int(min(life, 1.0 - life) * (uPixel > 1.5 ? 3.0 : 3.6 + 2.5 * h));
  if (below == 0) return abs(aside) <= arm ? 0.75 : 0.0;
  return arm > 0 && aside == -arm - 1 ? 0.5 : 0.0;
}

void main() {
  // No `discard`: some drivers work on after it, a return spares the rest.
  fragColor = vec4(0.0);
  ivec2 q = ivec2(floor(vAt / uPixel));
  vec2 at = (vec2(q) + 0.5) * uPixel;
  // How far from the middle, in radii, squared.
  float far = dot(at, at) / (uRadius * uRadius);
  bool eye = uEye > 0.5;
  if (far > (eye ? 1.3 : 1.2)) return;
  bulge = 1.0;
  behind = 0.0;
  if (eye) {
    // From afar the arms matter more than the heads they are made of.
    if (uPixel > 1.5) bulge = 0.6;
    // It turns in one piece, once in 36 seconds.
    vec2 spin = circle(uTime / 36.0 + uSeed);
    own = mat2(spin.x * uTurn, spin.y * uTurn, -spin.y, spin.x);
  } else {
    bulge = 1.2;
    // Its front ahead, its head towards the pole.
    float side = uWay.x < 0.0 ? -uTurn : uTurn;
    own = mat2(uWay.x, -uWay.y * side, uWay.y, uWay.x * side);
  }
  float dither = sieve(q);
  float space = room(at);
  if (eye && space < -0.45) return;

  // The clouds, where the highest of them would find room.
  float v = space * 1.2 - 0.44;
  if (space > -0.02) {
    vec4 n = heads(at);
    v = thick(space, n);
    if (v > 0.08 * dither) {
      // Lit from the upper left: each head, then the whole.
      vec4 up = heads(at - max(uPixel, 1.5) * vec2(0.7, 0.9));
      float light = (n.g - up.g) * 2.6 * bulge + clamp(slope, -0.5, 0.5) * 0.45;
      light += min(v, 1.0) * 0.32 + (eye ? 0.46 : 0.38);
      vec3 c = lit(shades(light * 5.0 + (dither - 0.5) * 0.55));
      if (uFlash.z > 0.0) {
        // The heads round the lightning are lit from within, for an instant.
        float near = 1.0 - length(at - uFlash.xy) / (uRadius * 0.34);
        float glow = floor(near * uFlash.z * 3.6 + light + dither * 0.8);
        if (near > 0.0 && glow > 0.0) c = mix(c, vec3(0.93, 0.96, 1.0), min(glow, 3.0) * 0.3);
      }
      fragColor = vec4(c, v > 0.45 ? 0.72 : v > 0.2 ? 0.64 : 0.55);
      return;
    }
  }

  // Behind the bank of a storm at sea, a low grey sheet.
  float sheet = clamp(behind * 5.0, 0.0, 1.0) * (1.0 - smoothstep(0.45, 1.05, far)) * uStrength;
  // How thick the cloud is that takes the light from here.
  float over = -1.0;
  if (space - slope > -0.25) {
    vec2 from = at - SHADE;
    float s = room(from);
    if (s > -0.02) over = thick(s, heads(from));
  }

  // Drops and crests belong to the map, not to the storm that goes by.
  ivec2 on = q + ivec2(floor(uMiddle / uPixel + 0.5));
  float wet = eye ? clamp(max(1.3 + v * 1.7, over * 8.0), 0.0, 1.0) * uStrength : sheet * 2.0;
  float d = wet > 0.1 ? drop(on, wet) : 0.0;
  if (d > 0.0) {
    fragColor = vec4(lit(eye ? vec3(0.88, 0.94, 0.97) : vec3(0.80, 0.86, 0.90)), d);
    return;
  }
  if (eye) {
    float shade = floor(clamp(over * 2.2, 0.0, 1.0) * 2.0 + dither) / 2.0;
    fragColor = vec4(lit(vec3(0.36, 0.40, 0.46)), shade * 0.24);
    return;
  }
  if (sheet < 0.4) d = crest(on, 0.8 * clamp(4.8 - 4.0 * far, 0.0, 1.0) * uStrength);
  if (d > 0.0) {
    fragColor = vec4(lit(vec3(0.95, 0.97, 0.97)), d);
    return;
  }
  if (over > 0.12 * dither) {
    // The bank's dark foot.
    fragColor = vec4(lit(vec3(0.33, 0.38, 0.46)), over > 0.3 * dither ? 0.5 : 0.36);
    return;
  }
  if (sheet <= 0.0) return;
  float grey = floor(sheet * 2.7 + dither) / 3.0;
  fragColor = vec4(lit(vec3(0.49, 0.53, 0.58)), grey * 0.36);
}
