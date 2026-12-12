#version 300 es
precision highp float;

// SovNation landing marker: where your transport will put its troops ashore.
// A pixel-art planted banner (bordeaux pennant on a gold pole) inside a ring
// of eight gold diamonds that turns in steps. Everything snaps to a GRID×GRID
// pixel grid so it matches the rest of the pixel-art UI; motion is stepped.

uniform float uTime;        // seconds
uniform float uRingWidth;   // unused (kept for the shared uniform setup)

in vec2  vLocalPos;         // -1..1, +y = down on screen
flat in float vAlpha;

out vec4 fragColor;

const float GRID = 22.0;
const float PI = 3.14159265;

const vec3 INK      = vec3(0.110, 0.078, 0.141); // #1C1424
const vec3 GOLD     = vec3(0.843, 0.706, 0.416); // #d7b46a
const vec3 GOLD_LT  = vec3(0.953, 0.890, 0.690);
const vec3 GOLD_DK  = vec3(0.580, 0.443, 0.204);
const vec3 BORDEAUX = vec3(0.420, 0.067, 0.157);
const vec3 BORD_LT  = vec3(0.620, 0.157, 0.267);
const vec3 CREAM    = vec3(0.953, 0.925, 0.882); // #F3ECE1

void main() {
  // Pixel cell, centred: c in [-GRID/2, GRID/2), one unit per art pixel.
  vec2 c = floor((vLocalPos * 0.5 + 0.5) * GRID) - GRID * 0.5 + 0.5;
  float steps = floor(uTime * 4.0); // 4 animation frames per second

  vec4 col = vec4(0.0);

  // --- Ring of eight diamonds, rotating one sixteenth of a turn per step ---
  float rot = steps * (PI / 16.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * (PI / 4.0) + rot;
    vec2 d = floor(vec2(cos(a), sin(a)) * 8.5 + 0.5);
    float md = abs(c.x - d.x) + abs(c.y - d.y);
    if (md <= 1.0) {
      col = vec4(md < 0.5 ? GOLD_LT : GOLD, 1.0);
    } else if (md <= 2.0 && col.a < 1.0) {
      col = vec4(INK, 0.85);
    }
  }

  // --- Banner: pole, finial and a pennant that waves in two frames ---
  float wave = mod(steps, 2.0); // 0 or 1
  // Pole: x = -3, from y = -6 to y = 5 (screen down).
  bool pole = c.x == -3.0 && c.y >= -5.5 && c.y <= 5.5;
  bool poleEdge = (abs(c.x + 3.0) == 1.0) && c.y >= -5.5 && c.y <= 5.5;
  // Finial diamond on top of the pole.
  float fm = abs(c.x + 3.0) + abs(c.y + 7.0);
  // Pennant: rows y = -5..-1, swallow-tailed, growing to the right.
  float py = c.y + 3.0;            // -2..2 across the pennant
  float len = 6.0 - abs(py) * 0.5; // longer in the middle
  float px = c.x + 2.0;            // 0 at the pole's right edge
  float shift = (wave > 0.5 && abs(py) < 1.5) ? 1.0 : 0.0;
  bool flagBody = abs(py) <= 2.0 && px >= 0.0 && px <= len + shift - 1.0
    && !(abs(py) < 0.5 && px > len + shift - 2.5); // swallow-tail notch
  bool flagEdge = !flagBody && abs(py) <= 3.0 && px >= 0.0 && px <= len + shift;
  // Base: a little mound of sand where the troops land.
  bool mound = c.y >= 5.5 && c.y <= 6.5 && abs(c.x + 3.0) <= 3.0;
  bool moundTop = c.y >= 4.5 && c.y <= 5.5 && abs(c.x + 3.0) <= 1.0 && !pole;

  if (flagBody) {
    vec3 fc = py < -0.5 ? BORD_LT : BORDEAUX;
    if (abs(py) < 0.5 && px >= 1.0 && px <= 2.0) fc = CREAM; // emblem dot
    col = vec4(fc, 1.0);
  } else if (pole) {
    col = vec4(c.y < -2.5 ? GOLD_LT : GOLD, 1.0);
  } else if (fm <= 1.0) {
    col = vec4(fm < 0.5 ? GOLD_LT : GOLD, 1.0);
  } else if (mound || moundTop) {
    col = vec4(c.y > 5.5 ? GOLD_DK : GOLD, 1.0);
  } else if (flagEdge || poleEdge || fm <= 2.0 ||
             (c.y >= 4.5 && c.y <= 7.5 && abs(c.x + 3.0) <= 4.0)) {
    if (col.a < 1.0) col = vec4(INK, 0.9);
  }

  if (col.a < 0.01) discard;
  fragColor = vec4(col.rgb, col.a * vAlpha);
}
