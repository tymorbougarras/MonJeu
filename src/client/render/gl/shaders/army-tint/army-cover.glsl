// The share of the land that the dots of an army cover, for how dark it is
// told (0..1): they thicken faster than the shade, so that the eye tells two
// to one at a glance.
float covered(float dark) {
  return float(COVER) * pow(dark, float(COVER_BEND));
}
