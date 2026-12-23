/** What the season's events do to the map, as the screen is told of it: all of
 *  it each time, so that a picture made anew starts from the same. */

import type { DrySpell } from "../sky/DrySpells";
import type { Storm } from "../storms/Storms";
import type { Laid } from "./Soil";
import type { Fire } from "./Wildfire";

/** Cells of the climate over which something lies: a flood, a dry river. */
export interface LaidArea {
  /** Its own, for as long as it lasts. */
  readonly key: string;
  readonly what: Laid;
  readonly cells: readonly number[];
  /** Second of the game it came. */
  readonly since: number;
  /** Not under the trees. */
  readonly open?: true;
}

export interface SeasonPicture {
  readonly storms: readonly Storm[];
  readonly areas: readonly LaidArea[];
  readonly fires: readonly Fire[];
  /** Where no rain falls: the droughts, and the woods that burn. */
  readonly dry: readonly DrySpell[];
  /** Cells the floods spare: the ways military bridges keep dry. */
  readonly kept: ReadonlySet<number>;
}
