// Who stands in a cell and how dark they make it (ArmyPlaces.standing), for
// the shaders of ArmySwarm.
uniform usampler2D uStanding; // owner A, before << 8 | now, owner B, ...
uniform float uAlpha;         // from the last step of the troops to this one

float amount(uint pn) {
  return mix(float(pn >> 8u), float(pn & 255u), uAlpha) / 255.0;
}
