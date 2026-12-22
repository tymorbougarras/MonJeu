import type { GameView } from "../view/GameView";
import { withChronicle, withRavages } from "./ChronicleBytes";
import type { Chronicler } from "./Chronicler";

/**
 * Who writes the chronicle of which game. Apart from the chronicler itself,
 * which knows every city of the Earth: the parts that only save a game don't
 * load it.
 */
const chroniclers = new WeakMap<GameView, Chronicler>();
/** ...and who counts what war does to its houses (render/gl/places). */
const ravaged = new WeakMap<GameView, Writes>();

interface Writes {
  /** Null when there is nothing to keep. */
  write(): Uint8Array | null;
}

export function keepChronicler(game: GameView, chronicler: Chronicler): void {
  chroniclers.set(game, chronicler);
}

export function keepRavages(game: GameView, ravages: Writes): void {
  ravaged.set(game, ravages);
}

/** None for a replay, a speed test, a map that isn't the Earth. */
export function chroniclerOf(game: GameView): Chronicler | undefined {
  return chroniclers.get(game);
}

/**
 * The save of a game with its chronicle in it, and what war has done. To be
 * called as soon as the snapshot is there: the view stands at the same tick,
 * and nothing else has been awaited since.
 */
export function withStory(game: GameView, snapshot: Uint8Array): Uint8Array {
  let save = snapshot;
  for (const [writer, put] of [
    [ravaged.get(game), withRavages],
    [chroniclers.get(game), withChronicle],
  ] as const) {
    if (writer === undefined) continue;
    try {
      save = put(save, writer.write());
    } catch (e) {
      // The game itself is what must not be lost.
      console.warn("the chronicle could not be saved", e);
    }
  }
  return save;
}
