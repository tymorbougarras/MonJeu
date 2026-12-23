import { picture } from "./PlaceAtlas";
import { type Bundle, bundleOf, type Stage } from "./Plan";
import { SCAFFOLD_LASTS, scaffoldOf, type Stage as Size } from "./Stages";

/**
 * Raises the building `b` behind scaffolding, on its way to that size: poles
 * and a crane first, the building when they come down. Returns the scaffolding,
 * for whoever loses the building meanwhile.
 */
export function raiseBehindWorks(stage: Stage, b: Bundle, size: Size): Bundle {
  const works = bundleOf(b.site, true);
  const [building] = b.things;
  works.things.push({ ...building, picture: picture(scaffoldOf(size)) });
  works.patches.push(...b.patches.map((patch) => ({ ...patch })));
  stage.raise(works, 0.35);
  stage.raze(works, SCAFFOLD_LASTS);
  stage.raise(b, SCAFFOLD_LASTS);
  return works;
}
