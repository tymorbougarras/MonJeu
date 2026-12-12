/**
 * A player's territory and border colours. PlayerView uses this for live
 * players and the replay viewer (ReplayPalette) for a replay's, so both
 * draw a player the same way.
 */

import type { Team } from "@sovnation/engine-api/game/GameTypes";
import type { PlayerCosmetics } from "@sovnation/shared/WireSchemas";
import { type Colord, colord } from "colord";
import type { Theme } from "../theme/ThemeProvider";

/**
 * The theme's colours unless a colour or pattern cosmetic overrides them.
 * In team games the territory keeps the team colour. `themed` is the
 * theme's territory colour for the player (Theme.territoryColor), and
 * `focused` whether they're the local player, whose border stands out.
 */
export function resolvePlayerColors(
  theme: Pick<Theme, "borderColor" | "focusedBorderColor">,
  themed: Colord,
  cosmetics: PlayerCosmetics,
  team: Team | null,
  focused: boolean,
  /** SovNation's second tone for the player, when it has one. */
  secondary: Colord | null = null,
): { territory: Colord; border: Colord } {
  const themedBorder = secondary ?? theme.borderColor(themed);
  // A pattern without a palette of its own is drawn in the theme's colours.
  const palette = cosmetics.pattern
    ? (cosmetics.pattern.colorPalette ?? {
        primaryColor: themed.toHex(),
        secondaryColor: themedBorder.toHex(),
      })
    : undefined;
  const territory =
    team === null
      ? colord(
          cosmetics.color?.color ?? palette?.primaryColor ?? themed.toHex(),
        )
      : themed;
  // A chosen colour keeps the country's second tone (its flag's), or a
  // border derived from it; it is never one flat colour.
  const own = cosmetics.color?.color;
  const border = colord(
    palette?.secondaryColor ??
      (own !== undefined
        ? (secondary ?? theme.borderColor(colord(own))).toHex()
        : (focused ? theme.focusedBorderColor() : themedBorder).toHex()),
  );
  return { territory, border };
}
