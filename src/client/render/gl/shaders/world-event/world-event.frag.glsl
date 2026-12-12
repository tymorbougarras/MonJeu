#version 300 es
precision highp float;

// SovNation world events: one procedural animation per kind, drawn over the
// zone. Mild on purpose: tinted, soft-edged, never hiding the map.

in vec2 vLocal;

uniform float uRadius;
uniform int uKind;       // WorldEventKind
uniform float uTime;     // seconds, local clock
uniform float uWarn;     // 1 while announced, fades to 0 as it strikes
uniform float uStrike;   // seconds since it struck (< 0 before)
uniform float uFade;     // overall 0..1 (fades in on strike, out at the end)
uniform float uSeed;     // per event, so no two zones share a shape

out vec4 fragColor;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Distance to the nearest cell edge of a jittered grid (cracks, ice plates).
float cellEdge(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(hash(i + g), hash(i + g + 17.0));
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}

// Twinkling points: 1 near a live point of a grid of cell size 1.
float sparkles(vec2 p, float t, float density) {
  vec2 i = floor(p);
  vec2 f = fract(p) - 0.5;
  float h = hash(i);
  if (h > density) return 0.0;
  vec2 o = vec2(hash(i + 3.1), hash(i + 7.7)) - 0.5;
  float d = length(f - o * 0.6);
  float tw = 0.5 + 0.5 * sin(t * (2.0 + 4.0 * h) + h * 40.0);
  return smoothstep(0.18, 0.0, d) * tw;
}

// A zone is never a circle: its outline is a few soft lobes of noise that
// slowly swell, shrink and drift, and the space inside is warped too, so
// every ring drawn from it (edges, warnings, shock waves) wobbles like a
// cloud or a stain. 1 at the outline.
float shapeDist(vec2 v, float t) {
  vec2 seed = vec2(uSeed * 3.17, uSeed * 1.73);
  // Stretched along an axis of its own: a band, a tongue, never a disc.
  float th = uSeed * 2.4;
  mat2 rot = mat2(cos(th), sin(th), -sin(th), cos(th));
  vec2 q = rot * v;
  q.y *= 1.45;
  q = q * 0.92;
  float len = max(length(q), 1e-4);
  vec2 dir = q / len;
  float lobes = fbm(dir * 1.9 + seed + vec2(t * 0.06, -t * 0.045));
  vec2 warp = vec2(
    fbm(q * 2.2 + seed + vec2(t * 0.07, 0.0)),
    fbm(q * 2.2 - seed.yx + vec2(0.0, -t * 0.06))
  ) - 0.47;
  return length(q + warp * 0.5) / (0.6 + 0.55 * lobes);
}

void main() {
  float t = uTime;
  float r = shapeDist(vLocal, t);   // 1 at the zone's (organic) edge
  vec2 w = vLocal * uRadius;        // tiles from the centre
  float ang = atan(vLocal.y, vLocal.x);

  // Soft body: the effect frays out towards a ragged, drifting edge.
  float fray = fbm(w * 0.07 + vec2(t * 0.08, -t * 0.06) + uSeed) - 0.5;
  float disc = 1.0 - smoothstep(0.5, 1.0, r + 0.3 * fray);
  vec3 col = vec3(0.0);
  float a = 0.0;

  if (uKind == 0) {
    // Pirates: dark water, a rotating dashed blockade ring.
    float ring = smoothstep(0.04, 0.0, abs(r - 0.92));
    float dash = step(0.5, fract(ang * 6.0 / 3.14159 + t * 0.25));
    col = vec3(0.45, 0.05, 0.08);
    a = disc * 0.16 + ring * dash * 0.75;
    float rip = sin(r * 40.0 - t * 2.0) * 0.5 + 0.5;
    a += disc * rip * 0.05;
  } else if (uKind == 1) {
    // Sea storm: slate clouds, rain streaks and the odd lightning flash.
    float c = fbm(w * 0.06 + vec2(t * 0.15, t * 0.05));
    float rain = step(0.93, fract((w.x + w.y * 0.35) * 0.6 + t * 3.0 + hash(floor(w * 0.6)) ));
    float flash = step(0.985, noise(vec2(t * 2.0, 3.0))) * 0.5;
    col = mix(vec3(0.22, 0.27, 0.35), vec3(0.85, 0.9, 1.0), flash + rain * 0.3);
    a = disc * (0.28 * c + 0.12 + rain * 0.12 + flash * 0.4);
  } else if (uKind == 2) {
    // Hurricane: white spiral arms turning round a clear eye.
    float spiral = sin(ang * 3.0 + log(max(r, 0.02)) * 9.0 + t * 1.6);
    float cloud = fbm(w * 0.08 + vec2(t * 0.1));
    float arms = smoothstep(0.1, 0.9, spiral * 0.5 + 0.5) * (0.6 + 0.5 * cloud);
    float eye = smoothstep(0.06, 0.14, r);
    col = vec3(0.93, 0.95, 1.0);
    a = disc * eye * arms * 0.55;
  } else if (uKind == 3) {
    // Heatwave: warm glow with shimmering bands.
    float shimmer = sin(w.y * 0.5 + sin(w.x * 0.15 + t * 1.5) * 2.0 + t * 2.0);
    col = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.82, 0.35), shimmer * 0.5 + 0.5);
    a = disc * (0.16 + 0.06 * shimmer) * (1.0 - r * 0.4);
  } else if (uKind == 4) {
    // Drought: ochre with dry cracks.
    float e = cellEdge(w * 0.12);
    float crack = smoothstep(0.08, 0.0, e);
    col = mix(vec3(0.78, 0.6, 0.32), vec3(0.35, 0.22, 0.1), crack);
    a = disc * (0.16 + crack * 0.25 * (0.8 + 0.2 * sin(t)));
  } else if (uKind == 5) {
    // Flood: blue tint with drifting ripples.
    float rip = sin(length(w + vec2(sin(t * 0.3), cos(t * 0.2)) * 6.0) * 0.7 - t * 2.0);
    col = vec3(0.25, 0.5, 0.85);
    a = disc * (0.2 + 0.08 * rip);
  } else if (uKind == 6) {
    // Great cold: frost and falling snow.
    float frost = fbm(w * 0.1);
    float snow = sparkles(w * 0.35 + vec2(0.0, t * 1.2), t, 0.35);
    col = vec3(0.85, 0.93, 1.0);
    a = disc * (0.18 * frost + 0.08 + snow * 0.6);
  } else if (uKind == 7) {
    // Earthquake: brown shock rings rolling out from the epicentre.
    float wave = fract(r * 4.0 - t * 1.2);
    float ring = smoothstep(0.15, 0.0, abs(wave - 0.5)) * (1.0 - r);
    col = vec3(0.55, 0.36, 0.2);
    a = disc * (0.08 + ring * 0.45);
  } else if (uKind == 8) {
    // Volcano: grey ash drifting east, a red glow at the vent.
    float ash = fbm(w * 0.05 - vec2(t * 0.25, t * 0.05));
    float glow = smoothstep(0.18, 0.0, r);
    col = mix(vec3(0.35, 0.33, 0.33), vec3(1.0, 0.3, 0.05), glow);
    a = disc * (0.45 * ash + 0.12) + glow * 0.6;
  } else if (uKind == 9) {
    // Forest fire: flickering flames and embers.
    float f = fbm(w * 0.15 + vec2(0.0, -t * 1.4));
    float ember = sparkles(w * 0.5 + vec2(0.0, -t * 2.0), t * 3.0, 0.25);
    col = mix(vec3(0.9, 0.2, 0.05), vec3(1.0, 0.75, 0.2), f);
    a = disc * (smoothstep(0.45, 0.8, f) * 0.5 + 0.08 + ember * 0.6);
  } else if (uKind == 10 || uKind == 18) {
    // Resource boom / new deposit: gold sparkles and a soft gold ring.
    float s = sparkles(w * 0.3, t, 0.3);
    float ring = smoothstep(0.05, 0.0, abs(r - 0.9 - 0.03 * sin(t * 2.0)));
    col = uKind == 10 ? vec3(1.0, 0.82, 0.35) : vec3(0.6, 0.95, 0.55);
    a = disc * (0.12 + s * 0.8) + ring * 0.5;
  } else if (uKind == 12) {
    // Epidemic: sickly green blobs pulsing.
    float b = fbm(w * 0.09 + vec2(t * 0.1, -t * 0.08));
    float pulse = 0.5 + 0.5 * sin(t * 1.3);
    col = vec3(0.45, 0.75, 0.25);
    a = disc * smoothstep(0.45, 0.75, b) * (0.25 + 0.15 * pulse);
  } else if (uKind == 13) {
    // Port strike: a slow mauve dashed cordon.
    float ring = smoothstep(0.035, 0.0, abs(r - 0.93));
    float dash = step(0.5, fract(ang * 10.0 / 3.14159));
    float pulse = 0.6 + 0.4 * sin(t * 1.5);
    col = vec3(0.6, 0.35, 0.9);
    a = disc * 0.08 + ring * dash * pulse * 0.8;
  } else if (uKind == 14) {
    // Tsunami: big waves rolling outward.
    float wave = fract(r * 2.5 - t * 0.7);
    float crest = smoothstep(0.2, 0.0, abs(wave - 0.5));
    col = mix(vec3(0.15, 0.4, 0.7), vec3(0.9, 0.97, 1.0), crest);
    a = disc * (0.12 + crest * 0.45);
  } else if (uKind == 15) {
    // Sandstorm: sand streaming west to east.
    float s = fbm(vec2(w.x * 0.04 - t * 0.9, w.y * 0.16));
    col = vec3(0.86, 0.7, 0.42);
    a = disc * (0.2 + smoothstep(0.35, 0.8, s) * 0.45);
  } else if (uKind == 16) {
    // Sea ice: white plates with dark seams.
    float e = cellEdge(w * 0.1 + vec2(t * 0.02, 0.0));
    float seam = smoothstep(0.06, 0.0, e);
    col = mix(vec3(0.92, 0.97, 1.0), vec3(0.4, 0.55, 0.7), seam);
    a = disc * (0.35 - seam * 0.15);
  } else if (uKind == 17) {
    // Coup: a red pulse beating at the capital of the revolt.
    float beat = pow(0.5 + 0.5 * sin(t * 3.0), 4.0);
    float ring = smoothstep(0.06, 0.0, abs(r - fract(t * 0.6)));
    col = vec3(0.85, 0.1, 0.15);
    a = disc * (0.12 + beat * 0.15) + ring * disc * 0.4;
  } else if (uKind == 19) {
    // Locusts: a dark swarm moving in waves.
    vec2 q = w * 0.45 + vec2(sin(t * 0.7) * 4.0 + t * 1.5, cos(t * 0.5) * 3.0);
    float swarm = sparkles(q, t * 6.0, 0.55) * smoothstep(0.3, 0.7, fbm(w * 0.05 + t * 0.1));
    col = vec3(0.25, 0.22, 0.08);
    float cloud = smoothstep(0.4, 0.7, fbm(w * 0.06 + vec2(t * 0.2, 0.0)));
    a = disc * (0.12 + cloud * 0.3 + swarm * 0.6);
  }

  // Strong enough to be noticed at a glance: boost the pattern, add a soft
  // tinted veil and a rim in the event's colour so the zone always reads.
  // No stamped outline: a faint, broken glow where the edge frays.
  float rim = smoothstep(0.14, 0.0, abs(r + 0.3 * fray - 0.9)) *
    smoothstep(0.35, 0.75, fbm(w * 0.12 - vec2(t * 0.15, 0.0) + uSeed));
  a = min(a * 1.8, 0.75) + disc * 0.07 + rim * 0.3;
  a *= uFade;

  // Announced: a gold ring closing in on the zone, beating.
  if (uWarn > 0.0) {
    float closing = 1.0 + 0.25 * fract(-t * 0.8);
    float ring = smoothstep(0.035, 0.0, abs(r - closing)) * (2.0 - closing) ;
    float edge = smoothstep(0.03, 0.0, abs(r - 1.0)) * (0.5 + 0.5 * sin(t * 6.0));
    col = mix(col, vec3(0.84, 0.7, 0.42), uWarn);
    a = max(a, uWarn * (ring * 0.7 + edge * 0.6));
  }

  // The strike: one shockwave rolling past the edge.
  if (uStrike >= 0.0 && uStrike < 1.2) {
    float front = uStrike / 0.9;
    float shock = smoothstep(0.06, 0.0, abs(r - front)) * (1.0 - uStrike / 1.2);
    col = mix(col, vec3(1.0, 0.95, 0.85), shock);
    a = max(a, shock * 0.8);
  }

  if (a < 0.003) discard;
  fragColor = vec4(col, min(a, 0.85));
}
