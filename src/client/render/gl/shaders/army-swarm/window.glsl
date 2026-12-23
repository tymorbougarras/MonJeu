// The ground in view as ArmySwarm knows it: one texel a pixel of the map's
// drawing (uBlock tiles wide), wrapping round as the camera moves.
uniform float uBlock;
uniform ivec2 uRound; // the size of the textures, less one: a power of two

ivec2 blockOf(vec2 tile) {
  return ivec2(floor(tile / uBlock)) & uRound;
}
