#version 300 es
precision highp float;

// SovNation particles: sparks, embers, smoke, dust, foam, coins. Each one is
// a square of whole pixels whose whole flight is worked out here from its
// birth, so nothing is sent again after it is born.
layout(location = 0) in vec2 aCorner;  // 0..1
layout(location = 1) in vec4 aMove;    // x, y (tiles), vx, vy (tiles/s)
layout(location = 2) in vec4 aTime;    // birth (s), life (s), height (tiles), climb (tiles/s)
layout(location = 3) in vec4 aBody;    // size (tiles), drag (1/s), gravity (tiles/s2), ramp
layout(location = 4) in vec4 aColor;   // the country's colour, for the ramps that wear it

uniform mat3 uCamera;
uniform float uNow;    // s
uniform float uPixel;  // side of one drawn pixel, in tiles

flat out float vLife;  // 0 at birth, 1 at death
flat out float vRamp;
flat out vec3 vColor;
flat out float vSeed;
out vec2 vIn;          // 0..1 across it
flat out float vFace;  // a coin: 1 seen in full, 0 edge on
flat out float vCorner; // ... and what its corners lose to be round

void main() {
  float age = uNow - aTime.x;
  float life = age / aTime.y;
  vLife = life;
  vRamp = aBody.w;
  vColor = aColor.rgb;
  vSeed = aColor.a;
  if (life < 0.0 || life >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0); // not born yet, or gone
    return;
  }
  float drag = aBody.y;
  float glide = drag > 0.001 ? (1.0 - exp(-drag * age)) / drag : age;
  float height = max(0.0, aTime.z + aTime.w * glide - 0.5 * aBody.z * age * age);
  vec2 at = aMove.xy + aMove.zw * glide - vec2(0.0, height);
  // Whole pixels only: position and size both sit on the pixel grid.
  float side = max(1.0, floor(aBody.x / uPixel + 0.5)) * uPixel;
  vec2 low = floor((at - side * 0.5) / uPixel + 0.5) * uPixel;
  vIn = aCorner;
  vFace = 1.0;
  vCorner = 0.0;
  vec2 size = vec2(side);
  if (aBody.w > 12.5) {
    // A soldier: twice as tall as wide.
    size.x = max(1.0, floor(side / uPixel * 0.5 + 0.5)) * uPixel;
  } else if (aBody.w > 10.5) {
    // A coin turns: it narrows to its edge and opens again.
    vFace = abs(cos(3.14159 * (vSeed + age * 1.5)));
    size.x = max(1.0, floor(side / uPixel * vFace + 0.5)) * uPixel;
    if (size.x >= 3.0 * uPixel) vCorner = 1.0 / floor(side / uPixel + 0.5);
    low.x += floor((side - size.x) * 0.5 / uPixel) * uPixel;
  }
  vec3 clip = uCamera * vec3(low + aCorner * size, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
