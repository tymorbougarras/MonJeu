import { Difficulty, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../resources/lang/en.json";
import {
  DIFFICULTY_TROOP_PERCENT,
  DifficultyInfo,
} from "../../src/client/components/DifficultyInfo";
import { playerInfo, setup } from "../util/Setup";

const DIFFICULTIES = [
  Difficulty.Easy,
  Difficulty.Medium,
  Difficulty.Hard,
  Difficulty.Impossible,
];

describe("DIFFICULTY_TROOP_PERCENT", () => {
  it.each(DIFFICULTIES)("matches the simulation on %s", async (difficulty) => {
    const game = await setup("plains", { difficulty });
    const human = game.addPlayer(playerInfo("human", PlayerType.Human));
    const nation = game.addPlayer(playerInfo("nation", PlayerType.Nation));
    const percent = DIFFICULTY_TROOP_PERCENT[difficulty];

    const startRatio = nation.troops() / human.troops();
    const capRatio =
      game.config().maxTroops(nation) / game.config().maxTroops(human);

    expect(startRatio * 100).toBeCloseTo(percent);
    expect(capRatio * 100).toBeCloseTo(percent);
  });
});

describe("<difficulty-info>", () => {
  let info: DifficultyInfo | undefined;
  let languageFixture: HTMLElement | undefined;

  afterEach(() => {
    info?.remove();
    languageFixture?.remove();
    info = undefined;
    languageFixture = undefined;
  });

  function installTranslations() {
    const translations = Object.fromEntries(
      Object.entries(en.difficulty).map(([key, value]) => [
        `difficulty.${key}`,
        value,
      ]),
    );
    languageFixture = document.createElement("lang-selector");
    Object.assign(languageFixture, {
      translations,
      defaultTranslations: translations,
      currentLang: "en",
    });
    document.body.appendChild(languageFixture);
  }

  async function createInfo(difficultyKey: string) {
    installTranslations();
    info = document.createElement("difficulty-info") as DifficultyInfo;
    info.difficultyKey = difficultyKey;
    document.body.appendChild(info);
    await info.updateComplete;
    return info;
  }

  it.each(DIFFICULTIES)("says what %s changes", async (difficulty) => {
    const el = await createInfo(difficulty);
    const descriptions = en.difficulty as Record<string, string>;
    expect(el.textContent?.trim()).toBe(
      descriptions[`desc_${difficulty.toLowerCase()}`],
    );
  });

  // The text comes from translateText() at render time, and the element's
  // only property never changes: LangSelector has to requestUpdate() it by
  // tag once the language files are in, or it keeps showing raw keys.
  it("is registered for re-translation in LangSelector", () => {
    const source = fs.readFileSync(
      path.join(__dirname, "..", "..", "src", "client", "LangSelector.ts"),
      "utf8",
    );
    expect(source).toContain('"difficulty-info",');
  });

  it("renders nothing for an unknown difficulty", async () => {
    const el = await createInfo("Nightmare");
    expect(el.textContent?.trim()).toBe("");
  });
});
