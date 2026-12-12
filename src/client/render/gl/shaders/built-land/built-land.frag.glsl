#version 300 es
precision highp float;
precision highp usampler2D;

// SovNation built land: what a structure does to the ground around it, on
// its owner's land only. Towns lay out a street grid of small blocks that
// thins toward the edge; farms a patchwork of ploughed fields; airports a
// runway with its centre line. When a structure is placed, its footprint
// spreads out from the centre and a gold ring with dust rolls outward.

uniform usampler2D uTiles; // R16UI, owner in the low bits
uniform float uNow;

in vec2 vTile;
flat in vec4 vSite;  // x, y, radius, kind
flat in uint vOwner;
flat in float vAge;
out vec4 fragColor;

const uint OWNER = uint(OWNER_MASK);
const float KIND_TOWN = 0.0;
const float KIND_FIELDS = 1.0;
const float KIND_AIRPORT = 2.0;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 c = vSite.xy + 0.5;
  float radius = vSite.z;
  float kind = vSite.w;
  ivec2 t = ivec2(floor(vTile));
  ivec2 size = textureSize(uTiles, 0);
  bool inside = t.x >= 0 && t.y >= 0 && t.x < size.x && t.y < size.y;
  bool mine = inside && (texelFetch(uTiles, t, 0).r & OWNER) == vOwner;
  float d = distance(vTile, c);

  vec4 col = vec4(0.0);

  // Footprint grows out from the centre over 0.9 s once placed.
  float grow = clamp(vAge / 0.9, 0.0, 1.0);
  grow = 1.0 - (1.0 - grow) * (1.0 - grow);
  float reach = radius * grow;

  if (mine && d <= reach) {
    float edge = 1.0 - smoothstep(radius * 0.7, radius, d);
    vec2 cell = floor(vTile);
    if (kind == KIND_TOWN) {
      // Streets every third tile, blocks between them; blocks thin out.
      vec2 g = mod(cell - floor(c), 3.0);
      bool street = g.x == 0.0 || g.y == 0.0;
      float h = hash(floor((cell - floor(c)) / 3.0) + vSite.xy);
      if (street) {
        col = vec4(0.58, 0.54, 0.52, 0.34 * edge);
      } else if (h > 0.9) {
        col = vec4(0.40, 0.58, 0.32, 0.30 * edge); // a park
      } else if (h < 0.3 + 0.6 * edge) {
        // A block: lit roof edge on the top-left, shade bottom-right.
        vec2 f = fract(vTile);
        float lit = (f.x < 0.2 || f.y < 0.2) ? 0.12 : 0.0;
        float shade = (f.x > 0.8 || f.y > 0.8) ? -0.1 : 0.0;
        vec3 roof = mix(vec3(0.86, 0.80, 0.72), vec3(0.70, 0.40, 0.34),
                        hash(cell));
        col = vec4(roof + lit + shade, 0.42 * (0.4 + 0.6 * edge));
      }
    } else if (kind == KIND_FIELDS) {
      // Fields of 4x3 tiles, each its own crop and furrow direction.
      vec2 plot = floor((vTile - c) / vec2(4.0, 3.0));
      float h = hash(plot + vSite.xy);
      vec3 crop = h < 0.33 ? vec3(0.86, 0.74, 0.38)
                : h < 0.66 ? vec3(0.52, 0.66, 0.32)
                           : vec3(0.62, 0.48, 0.30);
      vec2 local = (vTile - c) * 3.0;
      float furrow = h > 0.5 ? fract(local.x) : fract(local.y);
      float line = step(0.6, furrow) * 0.12;
      vec2 pf = fract((vTile - c) / vec2(4.0, 3.0));
      bool hedge = pf.x < 0.06 || pf.y < 0.08;
      col = hedge ? vec4(0.22, 0.30, 0.16, 0.40 * edge)
                  : vec4(crop - line, 0.38 * edge);
    } else if (kind == KIND_AIRPORT) {
      vec2 p = vTile - c;
      float halfLen = radius * 0.9;
      if (abs(p.y) < 1.4 && abs(p.x) < halfLen) {
        bool centre = abs(p.y) < 0.2 && fract(p.x * 0.4) < 0.5;
        bool ends = abs(p.x) > halfLen - 1.2 && fract(p.y * 2.5) < 0.5;
        vec3 tarmac = vec3(0.24, 0.23, 0.26);
        col = vec4((centre || ends) ? vec3(0.95, 0.93, 0.86) : tarmac, 0.75);
      } else if (p.y > 1.4 && p.y < 5.0 && abs(p.x) < 4.0) {
        col = vec4(0.40, 0.38, 0.40, 0.45); // apron
      } else {
        col = vec4(0.55, 0.62, 0.40, 0.2 * edge); // mown grass
      }
    }
    // A soft rim where the footprint is still spreading.
    if (grow < 1.0) {
      float rim = 1.0 - smoothstep(0.0, 1.2, reach - d);
      vec3 base = col.a > 0.0 ? col.rgb : vec3(0.84, 0.71, 0.42);
      col = vec4(mix(base, vec3(0.84, 0.71, 0.42), rim * 0.7),
                 mix(col.a, 0.6, rim * 0.7));
    }
  }

  // Placement burst: a gold ring and a puff of dust rolling outward.
  if (vAge < 1.6) {
    float k = vAge / 1.6;
    float ringR = 1.5 + (radius * 0.9 + 3.0) * (1.0 - (1.0 - k) * (1.0 - k));
    float ring = 1.0 - smoothstep(0.0, 0.9, abs(d - ringR));
    float fade = 1.0 - k;
    vec4 burst = vec4(0.95, 0.80, 0.45, ring * fade * 0.85);
    float speck = hash(floor(vTile * 2.0) + floor(vAge * 12.0));
    if (speck > 0.93 && d < ringR && d > ringR * 0.4) {
      burst = max(burst, vec4(0.92, 0.86, 0.74, 0.55 * fade));
    }
    // Flash at the centre the moment it lands.
    float flash = (1.0 - smoothstep(0.0, 2.5, d)) * (1.0 - smoothstep(0.0, 0.35, vAge));
    burst = max(burst, vec4(1.0, 0.95, 0.8, flash * 0.8));
    // Over bare ground the burst keeps its own colour (no darkening).
    float over = col.a > 0.0 ? burst.a : 1.0;
    col = vec4(mix(col.rgb, burst.rgb, over), max(col.a, burst.a));
  }

  if (col.a <= 0.004) discard;
  fragColor = col;
}
