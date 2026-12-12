#version 300 es
precision highp float;

// SovNation's terrain: the baked colour per tile, plus pixel-art life drawn
// per tile from the kind/height tag in the texture's alpha (ColorUtils.ts):
// relief shading and grain on land, foam lapping on the shore, and wave
// crests that drift across the sea. Animated at a few frames per second so
// it moves like pixel art, and faded out when tiles are too small to see.

uniform sampler2D uTerrain;
uniform float uTime; // seconds
uniform float uZoom; // screen pixels per tile
// SovNation: 1 on the Earth, where land past the polar circles is frozen.
uniform float uPolar;
uniform vec2 uTemperateRows; // first and last+1 temperate rows

in vec2 vUV;
out vec4 fragColor;

const float TAG_DEEP = 32.0;
const float TAG_SHORE = 64.0;
const float TAG_LAND = 128.0;
const float TAG_BEACH = 160.0;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float tagAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  t = clamp(t, ivec2(0), size - 1);
  return floor(texelFetch(uTerrain, t, 0).a * 255.0 + 0.5);
}

float heightOf(float tag) {
  if (tag >= TAG_LAND && tag < TAG_BEACH) return tag - TAG_LAND;
  if (tag == TAG_BEACH) return 0.0;
  return -2.0;
}

void main() {
  vec2 size = vec2(textureSize(uTerrain, 0));
  ivec2 t = ivec2(floor(vUV * size));
  vec4 c = texelFetch(uTerrain, t, 0);
  float tag = floor(c.a * 255.0 + 0.5);
  vec3 col = c.rgb;
  vec2 tf = vec2(t);
  // Pixel-art time: six frames a second.
  float ft = floor(uTime * 6.0) / 6.0;
  float detail = clamp((uZoom - 0.6) / 1.4, 0.0, 1.0);

  bool land = tag >= TAG_LAND && tag <= TAG_BEACH;
  if (land) {
    // Land in relief: a hillshade lit from the north-west (the slope from
    // the four neighbours), and the shadow a high ridge casts to its
    // south-east, so ranges stand up off the map. Plus a faint grain.
    float h = heightOf(tag);
    float hW = max(heightOf(tagAt(t + ivec2(-1, 0))), 0.0);
    float hE = max(heightOf(tagAt(t + ivec2(1, 0))), 0.0);
    float hN = max(heightOf(tagAt(t + ivec2(0, -1))), 0.0);
    float hS = max(heightOf(tagAt(t + ivec2(0, 1))), 0.0);
    vec3 n = normalize(vec3((hW - hE) * 0.55, (hN - hS) * 0.55, 1.0));
    vec3 light = normalize(vec3(-0.6, -0.6, 0.55));
    float lambert = dot(n, light) - light.z;
    float shade = clamp(lambert, -0.45, 0.35);
    float shadowed = 0.0;
    for (int k = 1; k <= 5; k++) {
      float hk = heightOf(tagAt(t + ivec2(-k, -k)));
      shadowed = max(shadowed, step(float(k) * 1.4, hk - h));
    }
    float grain = (hash(tf) - 0.5) * 0.06;
    // The relief shows from afar too, the grain only up close.
    col *= 1.0 + shade * 0.55 - shadowed * 0.14;
    col *= 1.0 + grain * detail;
  }
  // Frozen land: a cold glaze with a few glints of ice, so the land planes
  // fly over and armies avoid can be told at a glance.
  float row = tf.y;
  bool frozen =
    uPolar > 0.5 && (row < uTemperateRows.x || row >= uTemperateRows.y);
  if (frozen && land) {
    col = mix(col, vec3(0.84, 0.9, 1.0), 0.28);
    // Faint diagonal frost hatching: hard ground, like the mountains.
    float hatch = step(mod(tf.x + tf.y, 9.0), 0.9);
    col = mix(col, vec3(0.55, 0.7, 0.92), hatch * 0.22);
    float glint = step(0.985, hash(tf + floor(ft * 0.5) * 7.0));
    col = mix(col, vec3(1.0), glint * 0.6 * detail);
  }
  // The polar circles: a dotted ice-blue line across land and sea.
  if (
    uPolar > 0.5 &&
    (abs(row - (uTemperateRows.x - 1.0)) < 1.5 ||
      abs(row - uTemperateRows.y) < 1.5) &&
    mod(tf.x, 8.0) < 5.0
  ) {
    col = mix(col, vec3(0.75, 0.9, 1.0), 0.7);
  }
  if (tag == TAG_SHORE) {
    // Shore water: foam that laps in and out along the coast.
    float w = sin(tf.x * 0.8 + tf.y * 0.6 + ft * 2.4 + hash(floor(tf / 6.0)) * 6.0);
    if (w > 0.45) col = mix(col, vec3(0.97, 0.93, 0.86), 0.5 * detail);
  } else if (tag >= TAG_DEEP && tag < TAG_SHORE) {
    // Open sea: short wave crests drifting east, one per 16×8 cell, each
    // living a while then fading; a dark pixel row under each crest.
    vec2 cellSize = vec2(16.0, 8.0);
    vec2 cell = floor(tf / cellSize);
    vec2 local = tf - cell * cellSize;
    float r1 = hash(cell);
    float r2 = hash(cell + 17.0);
    float r3 = hash(cell + 41.0);
    float life = fract(ft * 0.22 + r3);
    float px = floor(mod(r1 * cellSize.x + ft * 1.5, cellSize.x));
    float py = floor(r2 * (cellSize.y - 1.0));
    float len = life < 0.15 || life > 0.45 ? 2.0 : 4.0;
    bool inRun = local.x >= px && local.x < px + len;
    if (life < 0.6 && inRun) {
      if (local.y == py) col = mix(col, vec3(0.78, 0.74, 1.0), 0.45 * detail);
      else if (local.y == py + 1.0) col *= 1.0 - 0.18 * detail;
    }
    // Slow swell: depth bands that breathe.
    float depth = tag - TAG_DEEP;
    float swell = step(0.5, fract((tf.x + tf.y * 2.0) / 48.0 - ft * 0.05 + depth * 0.02));
    col *= 1.0 + (swell - 0.5) * 0.04 * detail;
  }

  fragColor = vec4(col, 1.0);
}
