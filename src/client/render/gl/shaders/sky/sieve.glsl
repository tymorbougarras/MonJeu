// The map's own dither (paint.frag.glsl's sieve), worked out bit by bit: some
// drivers read an array of constants slowly.
float sieve(ivec2 p) {
  ivec2 low = p & 1;
  ivec2 high = (p >> 1) & 1;
  int at = 8 * (low.x ^ low.y) + 4 * low.y + 2 * (high.x ^ high.y) + high.y;
  return (float(at) + 0.5) / 16.0;
}
