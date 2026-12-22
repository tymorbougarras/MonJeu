import type { GameView } from "../view/GameView";
import { withChronicle } from "./ChronicleBytes";
import type { Chronicler } from "./Chronicler";

/**
 * Who writes the chronicle of which game. Apart from the chronicler itself,
 * which knows every city of the Earth: the parts that only save a game don't
 * load it.
 */
const chroniclers = new WeakMap<GameView, Chronicler>();

export function keepChronicler(game: GameView, chronicler: Chronicler): void {
  chroniclers.set(game, chronicler);
}

/** None for a replay, a speed test, a map that isn't the Earth. */
export function chroniclerOf(game: GameView): Chronicler | undefined {
  return chroniclers.get(game);
}

/**
 * The save of a game with its chronicle in it. To be called as soon as the
 * snapshot is there: the view stands at the same tick, and nothing else has
 * been awaited since.
 */
export function withStory(game: GameView, snapshot: Uint8Array): Uint8Array {
  const chronicler = chroniclers.get(game);
  if (chronicler === undefined) return snapshot;
  try {
    return withChronicle(snapshot, chronicler.write());
  } catch (e) {
    // The game itself is what must not be lost.
    console.warn("the chronicle could not be saved", e);
    return snapshot;
  }
}
