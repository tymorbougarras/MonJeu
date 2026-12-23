// Which pictures of a unit show. They were taken for a few headings only
// (unit_atlas.py, plane_atlas.py): it wears the two nearest to its own, each
// turned the little that is missing, and goes from one to the other as it
// turns. So it swings round without a step, whatever the angle.

flat out ivec4 vCells; // top-left corners of the two pictures, atlas pixels
flat out float vNext;  // how much of the second one shows, 0..1
flat out vec4 vAxes;   // the way it points on each of them
flat out float vSide;  // side of a picture, atlas pixels
flat out float vTexel; // atlas pixels a screen pixel
out vec4 vUvA;         // on the first one, 0..1; the same for its next lean
out vec4 vUvB;         // on the second one

const float TAU = 6.2831853;
/** Screen pixels a pixel of a picture takes, at the least: smaller ones make
 *  for smoother turns. */
const float SHARP = 0.75;
/** Share of the way from one to the next over which they blend. */
const float BLEND = 0.4;

mat2 turning(float by) {
  return mat2(cos(by), sin(by), -sin(by), cos(by));
}

/**
 * `block`: side of its pictures, corner of the one for heading 0. `p`: from
 * the middle of the unit, 1 is its size; `wide`: on a picture for that much of
 * the width of the plane, on that of its next lean (1: as it is).
 */
void picture(ivec3 block, float way, bool nearest, vec2 p, vec2 wide) {
  float exact = way / TAU * float(HEADINGS);
  float first = nearest ? floor(exact + 0.5) : floor(exact);
  float past = exact - first;
  int a = int(mod(first, float(HEADINGS)) + 0.5) % HEADINGS;
  int b = (a + 1) % HEADINGS;
  vCells = ivec4(block.yz + ivec2(0, a * block.x), block.yz + ivec2(0, b * block.x));
  vNext = nearest ? 0.0 : smoothstep(0.5 - BLEND * 0.5, 0.5 + BLEND * 0.5, past);
  vSide = float(block.x);
  float each = TAU / float(HEADINGS);
  vAxes = vec4(cos(float(a) * each), sin(float(a) * each),
               cos(float(b) * each), sin(float(b) * each));
  vec2 onA = p * turning(past * each);
  vec2 onB = p * turning((past - 1.0) * each);
  vec2 acrossA = vec2(-vAxes.y, vAxes.x);
  vec2 acrossB = vec2(-vAxes.w, vAxes.z);
  acrossA *= dot(onA, acrossA);
  acrossB *= dot(onB, acrossB);
  vUvA = vec4(onA + acrossA * (wide.x - 1.0), onA + acrossA * (wide.y - 1.0)) + 0.5;
  vUvB = vec4(onB + acrossB * (wide.x - 1.0), onB + acrossB * (wide.y - 1.0)) + 0.5;
}
