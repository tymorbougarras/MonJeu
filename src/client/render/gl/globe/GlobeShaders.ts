/** The globe's shaders put together: they share the shape of the sheet, the
 *  noise and the clouds. */

import { withRamps } from "../effects/ramp";
import blastVertSrc from "../shaders/globe/blast.vert.glsl?raw";
import cloudsBakeFragSrc from "../shaders/globe/clouds-bake.frag.glsl?raw";
import cloudsFragSrc from "../shaders/globe/clouds.frag.glsl?raw";
import enlargeFragSrc from "../shaders/globe/enlarge.frag.glsl?raw";
import globeFragSrc from "../shaders/globe/globe.frag.glsl?raw";
import globeVertSrc from "../shaders/globe/globe.vert.glsl?raw";
import namesFragSrc from "../shaders/globe/names.frag.glsl?raw";
import namesVertSrc from "../shaders/globe/names.vert.glsl?raw";
import plungeFragSrc from "../shaders/globe/plunge.frag.glsl?raw";
import reliefBakeFragSrc from "../shaders/globe/relief-bake.frag.glsl?raw";
import sheetSrc from "../shaders/globe/sheet.glsl?raw";
import spaceFragSrc from "../shaders/globe/space.frag.glsl?raw";
import spaceVertSrc from "../shaders/globe/space.vert.glsl?raw";
import warFragSrc from "../shaders/globe/war.frag.glsl?raw";
import warVertSrc from "../shaders/globe/war.vert.glsl?raw";
import cloudsSrc from "../shaders/shared/clouds.glsl?raw";
import noiseSrc from "../shaders/shared/noise3.glsl?raw";

function whole(source: string): string {
  return withRamps(
    source
      .replace("#include_sheet", sheetSrc)
      .replace("#include_noise", noiseSrc)
      .replace("#include_clouds", cloudsSrc),
  );
}

export const GLOBE_SHADERS = {
  ballVert: whole(globeVertSrc),
  ball: whole(globeFragSrc),
  clouds: whole(cloudsFragSrc),
  cloudsBake: whole(cloudsBakeFragSrc),
  reliefBake: whole(reliefBakeFragSrc),
  quadVert: whole(spaceVertSrc),
  space: whole(spaceFragSrc),
  enlarge: whole(enlargeFragSrc),
  plunge: whole(plungeFragSrc),
  namesVert: whole(namesVertSrc),
  names: whole(namesFragSrc),
  warVert: whole(warVertSrc),
  war: whole(warFragSrc),
  blastVert: whole(blastVertSrc),
};
