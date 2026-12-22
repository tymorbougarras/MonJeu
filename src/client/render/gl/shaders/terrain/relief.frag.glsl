#version 300 es
precision highp float;

// SovNation's land relief, worked out once per tile into a texture (RG8) that
// terrain.frag.glsl reads each frame: a hillshade lit from the north-west
// (the slope from the four neighbours), and the shadow a high ridge casts to
// its south-east, so ranges stand up off the map. It takes nine texels to
// find and never changes but where the land does.
//
// Green says whether the tile is land within two tiles of water, for the
// coastal ramparts (coastal-wall.frag.glsl), which stand nowhere else.

uniform sampler2D uTerrain; // alpha = kind/height tag (ColorUtils.ts)

out vec4 fragColor;

const float TAG_LAND = 128.0;
const float TAG_BEACH = 160.0;

float heightAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  t = clamp(t, ivec2(0), size - 1);
  float tag = floor(texelFetch(uTerrain, t, 0).a * 255.0 + 0.5);
  if (tag >= TAG_LAND && tag < TAG_BEACH) return tag - TAG_LAND;
  if (tag == TAG_BEACH) return 0.0;
  return -2.0;
}

bool isWaterAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return false;
  return texelFetch(uTerrain, t, 0).a * 255.0 + 0.5 < TAG_LAND;
}

/** Any water one or two tiles away straight, or one tile away diagonally. */
bool nearShore(ivec2 t) {
  for (int k = 1; k <= 2; k++) {
    if (
      isWaterAt(t + ivec2(-k, 0)) || isWaterAt(t + ivec2(k, 0)) ||
      isWaterAt(t + ivec2(0, -k)) || isWaterAt(t + ivec2(0, k))
    ) return true;
  }
  return
    isWaterAt(t + ivec2(-1, -1)) || isWaterAt(t + ivec2(1, 1)) ||
    isWaterAt(t + ivec2(1, -1)) || isWaterAt(t + ivec2(-1, 1));
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  float h = heightAt(t);
  float hW = max(heightAt(t + ivec2(-1, 0)), 0.0);
  float hE = max(heightAt(t + ivec2(1, 0)), 0.0);
  float hN = max(heightAt(t + ivec2(0, -1)), 0.0);
  float hS = max(heightAt(t + ivec2(0, 1)), 0.0);
  vec3 n = normalize(vec3((hW - hE) * 0.55, (hN - hS) * 0.55, 1.0));
  vec3 light = normalize(vec3(-0.6, -0.6, 0.55));
  float lambert = dot(n, light) - light.z;
  float shade = clamp(lambert, -0.45, 0.35);
  float shadowed = 0.0;
  for (int k = 1; k <= RELIEF_REACH; k++) {
    float hk = heightAt(t + ivec2(-k, -k));
    shadowed = max(shadowed, step(float(k) * 1.4, hk - h));
  }
  float relief = 1.0 + shade * 0.55 - shadowed * 0.14;
  float shore = !isWaterAt(t) && nearShore(t) ? 1.0 : 0.0;
  fragColor = vec4((relief - RELIEF_MIN) / RELIEF_SPAN, shore, 0.0, 1.0);
}
