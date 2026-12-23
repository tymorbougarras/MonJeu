/** What the shaders that draw units, and what goes with them, share. */

import glideSrc from "../shaders/shared/glide.glsl?raw";
import picturesSrc from "../shaders/unit/pictures.glsl?raw";

/** A shader with glide.glsl where it says so. */
export const withGlide = (source: string) =>
  source.replace("#include_glide", glideSrc);

/** A shader with glide.glsl and pictures.glsl where it says so. */
export const withPictures = (source: string) =>
  withGlide(source).replace("#include_pictures", picturesSrc);
