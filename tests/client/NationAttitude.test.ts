import {
  type NationMood,
  type PlayerProfile,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { describe, expect, it, vi } from "vitest";
import { nationAttitude } from "../../src/client/hud/NationAttitude";
import type { GameView, PlayerView } from "../../src/client/view";

vi.mock("../../src/client/Utils", () => ({
  translateText: (key: string) => key,
}));

// One source for what a nation thinks of me: the hover card, its tag and the
// country's card all read it here.

function attitude(
  mood: NationMood,
  { war = false, peaceUntil = 0, type = PlayerType.Nation } = {},
) {
  const me = {
    smallID: () => 1,
    isAtWarWith: () => war,
    peaceUntil: () => peaceUntil,
  } as unknown as PlayerView;
  const other = { type: () => type } as unknown as PlayerView;
  const game = { myPlayer: () => me, ticks: () => 100 } as unknown as GameView;
  return nationAttitude(game, other, {
    stance: { temperament: "builder", moods: { 1: mood } },
  } as unknown as PlayerProfile);
}

describe("nationAttitude", () => {
  it("says its mood outside of a war", () => {
    expect(attitude("watching")).toEqual({
      word: "sovnation.stance.mood_watching",
      why: "sovnation.stance.why_watching",
      tone: "is-warn",
    });
  });

  it.each(["calm", "tired"] as const)(
    "never says a nation at war with me is after nobody (%s)",
    (mood) => {
      expect(attitude(mood, { war: true })).toEqual({
        word: "unit_info.at_war",
        why: "sovnation.stance.why_war",
        tone: "is-bad",
      });
    },
  );

  it("keeps the reason of a nation at war that has one", () => {
    expect(attitude("vengeful", { war: true })).toMatchObject({
      word: "unit_info.at_war",
      why: "sovnation.stance.why_vengeful",
    });
  });

  it("puts a peace that holds before anything else", () => {
    expect(attitude("vengeful", { war: true, peaceUntil: 200 })).toMatchObject({
      why: "sovnation.stance.why_peace",
      tone: "is-good",
    });
    expect(attitude("calm", { peaceUntil: 100 })?.word).toBe(
      "sovnation.stance.mood_calm",
    );
  });

  it("is for nations only", () => {
    expect(attitude("calm", { type: PlayerType.Human })).toBeNull();
  });
});
