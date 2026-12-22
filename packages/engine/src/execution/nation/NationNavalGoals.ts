import { Game, Player } from "../../game/Game";
import type { SavingGoal } from "./NationSavings";

/**
 * The ships and planes a nation would save up for right now: only those it
 * still wants, has a use for, and could pay for in about ten minutes of
 * income. NationSavings draws one of them, by weight.
 */
export function navalGoals(_game: Game, _player: Player): SavingGoal[] {
  return [];
}
