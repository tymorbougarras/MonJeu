// The seasons, as the whole map sees them (utils/Season.ts). They only exist
// on the Earth.

uniform float uSeason; // 0..1, the year from January to December
uniform float uPolar;  // 1 on the Earth
uniform float uRows;   // tiles from the top of the map to its bottom

// Degrees north of the equator, for a row of the map.
float northOf(float row) {
  return uPolar > 0.5 ? 90.3 - row / uRows * 175.5 : 0.0;
}

// 0 in summer, 1 in the middle of the winter of this side of the Earth.
float winterAt(float north) {
  float w = 0.5 + 0.5 * cos(uSeason * 6.28318);
  return north > 0.0 ? w : 1.0 - w;
}

// How cold a place has to be (paint.frag.glsl) for snow to lie there now.
float snowLineAt(float north) { return mix(0.88, 0.52, winterAt(north)); }

// Whether snow lies on the plains there, 0..1.
float snowAt(float north) {
  if (uPolar < 0.5) return 0.0;
  return smoothstep(0.0, 0.05, (abs(north) - 26.0) / 52.0 - snowLineAt(north));
}

// How many of the broad leaves have turned there, 0..1.
float turningAt(float north) {
  float away = abs(north);
  float when = fract(uSeason + (north > 0.0 ? 0.0 : 0.5));
  return smoothstep(0.68, 0.8, when) * smoothstep(0.98, 0.88, when) *
    smoothstep(28.0, 38.0, away) * smoothstep(66.0, 56.0, away);
}
