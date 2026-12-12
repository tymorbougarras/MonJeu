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

  if (tag >= TAG_LAND && tag <= TAG_BEACH) {
    // Land: light from the north-west, a step of shade per height step,
    // and a faint per-tile grain.
    float h = heightOf(tag);
    float hNW = heightOf(tagAt(t + ivec2(-1, -1)));
    float shade = clamp(h - hNW, -3.0, 3.0) * 0.035;
    float grain = (hash(tf) - 0.5) * 0.06;
    col *= 1.0 + (shade + grain) * detail;
  } else if (tag == TAG_SHORE) {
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
