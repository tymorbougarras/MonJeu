#version 300 es
precision highp float;

layout(location = 0) in vec2 aPos; // unit quad [0,1]x[0,1]

uniform mat3 uCamera;
uniform vec2 uShip;   // middle of the ship, in tiles
uniform vec2 uTurn;   // cosine and sine of the way its hull points
uniform vec2 uSize;   // of a mark: along the hull, and across; tiles
uniform float uFirst; // where the first one stands along the hull
uniform float uStep;  // from one to the next
uniform float uAside; // how far they are from the middle of the deck

void main() {
  vec2 at = vec2(uFirst + float(gl_InstanceID) * uStep, uAside)
    + (aPos - 0.5) * uSize;
  vec2 tile = uShip + vec2(
    at.x * uTurn.x - at.y * uTurn.y,
    at.x * uTurn.y + at.y * uTurn.x);
  gl_Position = vec4((uCamera * vec3(tile, 1.0)).xy, 0.0, 1.0);
}
