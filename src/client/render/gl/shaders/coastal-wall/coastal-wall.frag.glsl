#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation coastal battery: the rampart along its owner's shore inside the
// battery's zone, drawn as a stone wall with a lit top, a shaded face toward
// the sea and crenels; and the zone's edge as a faint dashed ring.

uniform sampler2D uTerrain; // RGBA8, alpha = kind/height tag
uniform sampler2D uRelief;  // RG8, green = land near a shore (relief.frag.glsl)
uniform usampler2D uTiles;  // R16UI, owner in the low bits
uniform vec3 uBattery;      // x, y, radius in tiles
uniform uint uOwner;        // small id of the battery's owner
uniform vec3 uColor;        // owner's tone
uniform float uTime;        // seconds, for the raise-up when built
uniform float uAge;         // seconds since the wall was first drawn

in vec2 vTile;
out vec4 fragColor;

const float TAG_LAND = 128.0;
const uint OWNER = uint(OWNER_MASK);

bool isLandAt(ivec2 t) {
  ivec2 size = textureSize(uTerrain, 0);
  if (t.x < 0 || t.y < 0 || t.x >= size.x || t.y >= size.y) return true;
  return texelFetch(uTerrain, t, 0).a * 255.0 + 0.5 >= TAG_LAND;
}

bool mineAt(ivec2 t) {
  return (texelFetch(uTiles, t, 0).r & OWNER) == uOwner;
}

void main() {
  ivec2 t = ivec2(floor(vTile));
  vec2 local = fract(vTile);
  float d = distance(vec2(t) + 0.5, uBattery.xy + 0.5);

  // The zone's edge: a dashed ring in the owner's tone.
  float ring = abs(distance(vTile, uBattery.xy + 0.5) - uBattery.z);
  vec4 outColor = vec4(0.0);
  if (ring < 0.35) {
    float ang = atan(vTile.y - uBattery.y, vTile.x - uBattery.x);
    float dash = step(0.5, fract(ang * uBattery.z / 6.2832 / 3.0));
    if (dash > 0.5) {
      outColor = vec4(mix(uColor, vec3(0.95, 0.9, 0.8), 0.4), 0.45);
    }
  }

  // The zone is mostly open sea and inland: one look tells it from a shore.
  bool shore = d <= uBattery.z && texelFetch(uRelief, t, 0).g > 0.5;
  if (shore && mineAt(t)) {
    bool w = !isLandAt(t + ivec2(-1, 0));
    bool e = !isLandAt(t + ivec2(1, 0));
    bool n = !isLandAt(t + ivec2(0, -1));
    bool s = !isLandAt(t + ivec2(0, 1));
    // The wall is two tiles thick: the shore and the row behind it (the
    // walk on top, lit, with no face).
    bool behind =
      !isLandAt(t + ivec2(-2, 0)) || !isLandAt(t + ivec2(2, 0)) ||
      !isLandAt(t + ivec2(0, -2)) || !isLandAt(t + ivec2(0, 2)) ||
      !isLandAt(t + ivec2(-1, -1)) || !isLandAt(t + ivec2(1, 1)) ||
      !isLandAt(t + ivec2(1, -1)) || !isLandAt(t + ivec2(-1, 1));
    if (!(w || e || n || s) && behind) {
      float rise = clamp(uAge, 0.0, 1.0);
      vec3 walk = mix(vec3(0.9, 0.85, 0.74), uColor, 0.18) * 1.04;
      walk *= 1.0 - 0.06 * step(0.9, max(local.x, local.y));
      outColor = vec4(walk, 0.9 * rise);
    } else if (w || e || n || s) {
      // Rises from the ground over its first second.
      float rise = clamp(uAge, 0.0, 1.0);
      vec3 stone = mix(vec3(0.83, 0.77, 0.66), uColor, 0.22);
      // Crenels: every other tile along the shore stands a step higher.
      bool merlon = ((t.x + t.y) & 1) == 0;
      vec3 c = stone * (merlon ? 1.08 : 0.92);
      // The face toward the sea, in shade: the wall stands up off the map.
      float face = 0.0;
      if (w) face = max(face, step(local.x, 0.32));
      if (e) face = max(face, step(0.68, local.x));
      if (n) face = max(face, step(local.y, 0.32));
      if (s) face = max(face, step(0.68, local.y));
      c *= 1.0 - face * 0.38;
      // A lit top edge and a thin mortar line.
      c += vec3(0.08) * step(0.82, 1.0 - abs(local.y - 0.5) * 2.0) * (1.0 - face);
      float mortar = step(0.94, max(local.x, local.y));
      c *= 1.0 - mortar * 0.25;
      outColor = vec4(c, 0.95 * rise);
    }
  }
  if (outColor.a <= 0.0) discard;
  fragColor = outColor;
}
