// A soldier of ArmySwarm, a texel of RGBA32UI: where it is (tiles, two
// floats), its way and its pace, and what it is.
struct Soldier {
  vec2 at;
  float way;  // rad
  float pace; // tiles a tick
  uint owner; // 0: nobody's, waits to be called up
  float life; // 0..1: how plain it shows
  bool gone;  // on its way out
  bool wades; // over water that its army crosses
  bool walks; // with the troops on the move, not with those that stand
};

const float TURN = 6.2831853;
const float PACE_MOST = 8.0;

Soldier soldierOf(uvec4 v) {
  Soldier s;
  s.at = uintBitsToFloat(v.rg);
  s.way = float(v.b >> 16u) / 65536.0 * TURN;
  s.pace = float(v.b & 65535u) / 65535.0 * PACE_MOST;
  s.owner = v.a & 4095u;
  s.life = float((v.a >> 12u) & 255u) / 255.0;
  s.gone = ((v.a >> 20u) & 1u) == 1u;
  s.wades = ((v.a >> 21u) & 1u) == 1u;
  s.walks = ((v.a >> 22u) & 1u) == 1u;
  return s;
}

uvec4 packed(Soldier s) {
  uint way = uint(fract(s.way / TURN) * 65536.0) & 65535u;
  uint pace = uint(clamp(s.pace / PACE_MOST, 0.0, 1.0) * 65535.0);
  uint life = uint(clamp(s.life, 0.0, 1.0) * 255.0 + 0.5);
  uint what = (s.gone ? 1u : 0u) | (s.wades ? 2u : 0u) | (s.walks ? 4u : 0u);
  return uvec4(
    floatBitsToUint(s.at),
    way << 16u | pace,
    s.owner | life << 12u | what << 20u
  );
}

uint scramble(uint x) {
  x ^= x >> 16u;
  x *= 0x7feb352du;
  x ^= x >> 15u;
  x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}

float part(uint x) {
  return float(x >> 8u) / 16777216.0;
}
