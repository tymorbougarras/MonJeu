// What the year makes of a colour of the palette (nature_kit.py), for all
// that draws with it. After season.glsl.

// How full a plant is in the cache: only a known place is fuller, and stays
// what it is where an army stands (land.frag.glsl).
const float GROWN = 0.7;
const float KNOWN = 0.9;

const int SUMMER = 0;
const int SPRING = 1;
const int AUTUMN = 2;
const int LATE = 3;
const int BARE = 4;
const int DRY = 5;
const vec3 SNOW = vec3(0.90, 0.94, 0.98);

float dice(ivec2 p) {
  uvec2 q = uvec2(p + 65536);
  uint h = q.x * 0x9E3779B1u + q.y * 0x85EBCA77u;
  h = (h ^ (h >> 15)) * 0x2C1B3C6Du;
  return float((h ^ (h >> 12)) >> 8) / 16777216.0;
}

// What the year has made of a plant; `luck` puts it a little early or late.
int lookOf(float north, float luck) {
  if (uPolar < 0.5) return SUMMER;
  float away = abs(north);
  float year = fract(uSeason + (north > 0.0 ? 0.0 : 0.5) + (luck - 0.5) * 0.09);
  if (away < 29.0) {
    // Between the tropics there is only a season without rain.
    return away > 5.0 && (year < 0.24 || year > 0.88) ? DRY : SUMMER;
  }
  // Further north, winter is longer.
  float far = smoothstep(35.0, 62.0, away) * 0.07;
  if (year < 0.19 + far || year > 0.93 - far) return BARE;
  if (year < 0.33 + far) return SPRING;
  if (year < 0.70 - far) return SUMMER;
  return year < 0.86 - far ? AUTUMN : LATE;
}
