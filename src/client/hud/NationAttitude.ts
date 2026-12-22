import {
  type NationMood,
  type PlayerProfile,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { translateText } from "../Utils";
import type { GameView, PlayerView } from "../view";

export type AttitudeTone = "is-bad" | "is-warn" | "is-good" | "";

const MOOD_TONE: Record<NationMood, AttitudeTone> = {
  atWar: "is-bad",
  vengeful: "is-bad",
  watching: "is-warn",
  afraid: "is-good",
  tired: "is-good",
  calm: "",
};

/** Moods that promise no attack: a lie while the war goes on. */
const NO_THREAT: readonly NationMood[] = ["calm", "tired"];

/** How a nation stands towards me, in the same words on every card. */
export interface NationAttitude {
  word: string;
  why: string;
  tone: AttitudeTone;
}

/**
 * The peace and the war first (both of us know them), then the mood the
 * nation decides by. Null for anyone but a nation, and until its mind is
 * known.
 */
export function nationAttitude(
  game: GameView,
  other: PlayerView,
  profile: PlayerProfile | null,
): NationAttitude | null {
  const me = game.myPlayer();
  if (!me || other === me || other.type() !== PlayerType.Nation) return null;
  const stance = profile?.stance;
  if (stance === undefined) return null;
  if (me.peaceUntil(other) > game.ticks()) {
    return {
      word: translateText("unit_info.at_peace"),
      why: translateText("sovnation.stance.why_peace"),
      tone: "is-good",
    };
  }
  const mood = stance.moods[me.smallID()] ?? "calm";
  if (me.isAtWarWith(other)) {
    const why = NO_THREAT.includes(mood) ? "war" : mood;
    return {
      word: translateText("unit_info.at_war"),
      why: translateText(`sovnation.stance.why_${why}`),
      tone: "is-bad",
    };
  }
  return {
    word: translateText(`sovnation.stance.mood_${mood}`),
    why: translateText(`sovnation.stance.why_${mood}`),
    tone: MOOD_TONE[mood],
  };
}
