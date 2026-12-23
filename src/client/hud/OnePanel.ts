import { EventBus, GameEvent } from "@sovnation/shared/EventBus";

/**
 * SovNation: the panels the player opens over the map. Only one is open at a
 * time, or they end up hiding the map: each says when it opens, and folds
 * when another one does. The fronts and the notifications are not among them,
 * they come and go with the game.
 */
export type HudPanel =
  | "build"
  | "operations"
  | "speed"
  | "goal"
  | "ranking"
  | "settings"
  | "stats"
  | "country";

/** The player opened `panel`: the others fold. */
export class PanelOpenedEvent implements GameEvent {
  constructor(public readonly panel: HudPanel) {}
}

/** Calls `fold` when a panel other than `panel` opens. */
export function foldForOthers(
  eventBus: EventBus,
  panel: HudPanel,
  fold: () => void,
): void {
  eventBus.on(PanelOpenedEvent, (e) => {
    if (e.panel !== panel) fold();
  });
}
