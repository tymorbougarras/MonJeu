#version 300 es
precision highp float;
precision highp usampler2D;

// The study view: flat sea, flat land, each country in its own colour behind a
// thick clean border, and inside that border a line that says what it is to
// the player. Nothing else is on the ground.

uniform usampler2D uTiles;     // R16UI, the owner of each tile
uniform usampler2D uTerrain;   // R8UI, bit 7: land, low bits: how high
uniform sampler2D  uPalette;   // the colours of the countries
uniform sampler2D  uTies;      // RGBA8, the line inside the border (a: is there)
uniform sampler2D  uWorld;     // the Earth's picture, clear where it is not
uniform float uEarth;          // 1: there is one
uniform ivec2 uMapSize;
uniform float uPx;             // tiles a CSS pixel
uniform vec3  uSea;
uniform vec3  uShallows;
uniform vec3  uLand;
uniform vec3  uRock;
uniform vec3  uInk;
uniform vec3  uVeil;
uniform float uColour;
uniform float uLight;
uniform uint  uLooked;         // the country looked at
uniform float uLooking;        // 0 to 1: how far the others have faded

in vec2 vWorldPos;
out vec4 fragColor;

const uint SEA = 0xffffu;

uint terrain(ivec2 t) {
  return texelFetch(uTerrain, t, 0).r;
}

ivec2 tileAt(vec2 at) {
  return clamp(ivec2(floor(at)), ivec2(0), uMapSize - 1);
}

// The ice nobody can cross is land; past the rim of the world is nothing.
bool landAt(ivec2 t) {
  uint ground = terrain(t);
  if ((ground & 128u) == 0u) return false;
  if ((ground & 31u) != 31u || uEarth < 0.5) return true;
  return textureLod(uWorld, (vec2(t) + 0.5) / vec2(uMapSize), 0.0).a >= 0.5;
}

// Who has the land there: 0 nobody, SEA for water, which nobody ever has.
uint holder(vec2 at) {
  ivec2 t = tileAt(at);
  uint owner = texelFetch(uTiles, t, 0).r & uint(OWNER_MASK);
  if (owner != 0u) return owner;
  return landAt(t) ? 0u : SEA;
}

bool land(vec2 at) {
  return landAt(tileAt(at));
}

const vec2 WAYS[8] = vec2[8](
  vec2(1.0, 0.0), vec2(0.7071, 0.7071), vec2(0.0, 1.0), vec2(-0.7071, 0.7071),
  vec2(-1.0, 0.0), vec2(-0.7071, -0.7071), vec2(0.0, -1.0), vec2(0.7071, -0.7071)
);

// Whether a country ends that way, so many tiles from here. A river it holds
// both banks of is no end of it.
bool ends(uint here, vec2 way, float far) {
  uint there = holder(vWorldPos + way * far);
  if (there != SEA) return there != here;
  for (float on = 1.5; on < 6.5; on += 1.5) {
    if (holder(vWorldPos + way * (far + on)) == here) return false;
  }
  return true;
}

// Water with land close by on both sides.
bool river() {
  for (int i = 0; i < 4; i++) {
    bool a = false;
    bool b = false;
    for (float far = 1.0; far < 3.5; far += 1.0) {
      a = a || land(vWorldPos + WAYS[i] * far);
      b = b || land(vWorldPos - WAYS[i] * far);
    }
    if (a && b) return true;
  }
  return false;
}

void main() {
  uint here = holder(vWorldPos);
  if (here == SEA) {
    bool coast = false;
    for (int i = 0; i < 8 && !coast; i++) {
      coast = land(vWorldPos + WAYS[i] * 5.0 * uPx);
    }
    fragColor = vec4(coast && !river() ? uShallows : uSea, 1.0);
    return;
  }

  vec3 c = uLand;
  vec4 tie = vec4(0.0);
  if (here == 0u) {
    if ((terrain(tileAt(vWorldPos)) & 31u) == 31u) c = uRock;
  } else {
    c = texelFetch(uPalette, ivec2(int(here), 0), 0).rgb;
    c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, uColour) * uLight;
    tie = texelFetch(uTies, ivec2(int(here), 0), 0);
  }
  float faded = here == uLooked ? 0.0 : uLooking;
  float wide = tie.a > 0.0 ? 6.0 : 5.0;
  bool edge = false;
  for (int i = 0; i < 8 && !edge; i++) {
    edge = ends(here, WAYS[i], wide * uPx);
  }
  vec3 plain = c;
  float line = 0.0;
  if (edge) {
    // Its own colour, deeper, for a country that is nothing to the player.
    c = tie.a > 0.0 ? tie.rgb : here == 0u ? c : c * 0.84;
    // The ink on both sides of a border, thinner round a country's shores.
    for (int i = 0; i < 8; i++) {
      uint there = holder(vWorldPos + WAYS[i] * 1.6 * uPx);
      if (there != here && there != SEA) line = 1.0;
      if (line == 0.0 && here != 0u && ends(here, WAYS[i], 0.8 * uPx)) {
        line = 0.85;
      }
    }
  }
  c = mix(c, uVeil, faded * (here == 0u ? 0.35 : 0.74));
  c = mix(c, uInk, line * (1.0 - 0.6 * faded));
  fragColor = vec4(c, 1.0);
}
