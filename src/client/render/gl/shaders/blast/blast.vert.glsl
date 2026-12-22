#version 300 es
precision highp float;

// SovNation blasts, one quad each (kinds: see BlastPass.ts).
layout(location = 0) in vec2 aCorner; // 0..1
layout(location = 1) in vec4 aAt;     // x, y, size (tiles), seed (0..1)
layout(location = 2) in vec4 aWhat;   // kind, birth (s), life (s), angle (rad)
layout(location = 3) in vec4 aTint;   // the country's colour; a: pace

uniform mat3 uCamera;
uniform float uNow; // s

out vec2 vWorld;          // tiles
flat out vec2 vCenter;
flat out float vSize;
flat out float vSeed;
flat out float vKind;
flat out float vAge;      // s, at the blast's own pace
flat out float vLife;     // 0..1
flat out float vAngle;
flat out vec3 vTint;
// What the quad covers around the centre, in sizes: left/right, up, down.
vec3 reach(float kind) {
  if (kind < 0.5) return vec3(2.25, 2.25, 2.25); // ground
  if (kind < 1.5) return vec3(1.3, 2.75, 0.55);  // cloud
  if (kind < 2.5) return vec3(1.5, 1.7, 1.5);    // burst
  if (kind < 3.5) return vec3(1.25, 1.5, 1.25);  // splash
  if (kind < 4.5) return vec3(1.3, 1.3, 1.3);    // whirl
  if (kind < 5.5) return vec3(1.15, 1.15, 1.15); // nova
  if (kind < 6.5) return vec3(2.05, 1.3, 1.05);  // dome
  if (kind < 7.5) return vec3(1.75, 5.0, 1.2);   // lance
  if (kind < 8.5) return vec3(1.0, 1.0, 1.0);    // molten
  if (kind < 9.5) return vec3(1.0, 3.2, 1.0);    // omen
  if (kind < 10.5) return vec3(2.8, 1.6, 3.1);   // canopy
  if (kind < 11.5) return vec3(2.0, 2.7, 1.0);   // column
  if (kind < 12.5) return vec3(1.0, 0.8, 0.8);   // slick
  if (kind < 13.5) return vec3(1.0, 1.0, 1.0);   // beacon
  if (kind < 14.5) return vec3(1.5, 1.9, 1.1);   // earth
  return vec3(1.8, 1.4, 1.4);                    // arc
}

void main() {
  float age = uNow - aWhat.y;
  vLife = age / aWhat.z;
  vAge = age * aTint.a;
  vKind = aWhat.x;
  vAngle = aWhat.w;
  vTint = aTint.rgb;
  vSize = aAt.z;
  vSeed = aAt.w;
  vCenter = aAt.xy;
  vWorld = vec2(0.0);
  if (vLife < 0.0 || vLife >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
    return;
  }
  vec3 r = reach(vKind) * vSize;
  vWorld = aAt.xy + vec2(mix(-r.x, r.x, aCorner.x), mix(-r.y, r.z, aCorner.y));
  vec3 clip = uCamera * vec3(vWorld, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
}
