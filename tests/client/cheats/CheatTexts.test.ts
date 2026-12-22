import {
  CHEAT_ATTACKS,
  CHEAT_CROWDS,
  CHEAT_EDITS,
  CHEAT_PACTS,
  CHEAT_POWERS,
  CHEAT_REFUSALS,
} from "@sovnation/engine-api/Cheats";
import { WORLD_EVENTS } from "@sovnation/engine-lib/game/WorldEvents";
import { describe, expect, it } from "vitest";
import en from "../../../resources/lang/en.json";
import fr from "../../../resources/lang/fr.json";
import { EYES } from "../../../src/client/cheats/CheatEyes";
import {
  ALERTS,
  AMBIENCES,
  ambienceKey,
  ENDINGS,
  GALLERY,
} from "../../../src/client/cheats/Gallery";
import { PRESETS } from "../../../src/client/cheats/Presets";
import { READY_GAMES } from "../../../src/client/cheats/ReadyGames";
import { STORIES } from "../../../src/client/cheats/StoryShows";
import { MAP_WAYS, TABS } from "../../../src/client/cheats/ui/Picks";

/** The texts whose key is made up while the game runs. */
const KEYS = [
  ...TABS.flatMap((t) => [`tab.${t}`, `tab_title.${t}`]),
  ...CHEAT_POWERS.flatMap((p) => [`power.${p}`, `power_hint.${p}`]),
  ...CHEAT_ATTACKS.map((a) => `attack.${a}`),
  ...[...CHEAT_EDITS, "inspect"].map((e) => `edit.${e}`),
  ...CHEAT_PACTS.flatMap((p) => [`pact.${p}`, `pact.${p}_done`]),
  ...CHEAT_CROWDS.flatMap((c) => [
    ...[`crowd.${c}`, `crowd.${c}_hint`, `crowd.${c}_done`],
  ]),
  ...CHEAT_REFUSALS.map((r) => `refusal.${r}`),
  ...Object.values(WORLD_EVENTS).map((e) => `event.${e.key}`),
  ...MAP_WAYS.map((w) => `way.${w}`),
  ...EYES.flatMap((e) => [`eyes.${e}`, `eyes.${e}_hint`]),
  ...PRESETS.flatMap((p) =>
    ["name", "hint", "done"].map((k) => `preset.${p}.${k}`),
  ),
  ...READY_GAMES.map((g) => `ready.${g.key}`),
  ...["lead", "armed", "armed_guerrilla", "armed_mercenaries"].map(
    (k) => `influence.${k}`,
  ),
  ...["on", "by", "left", "end", "ended"].map((k) => `influence.${k}`),
  ...GALLERY.flatMap((s) => [
    `shelf.${s.key}`,
    ...s.shows.map(([show]) => `show.${show}`),
  ]),
  ...ALERTS.map((a) => `show.alert_${a}`),
  ...AMBIENCES.map((a) => `show.${ambienceKey(a)}`),
  ...ENDINGS.map((e) => `show.ending_${e}`),
  ...STORIES.map((s) => `show.story_${s}`),
  ...["alerts", "ambiences", "story", "endings"].flatMap((s) => [
    `shelf.${s}`,
    `show_${s}_lead`,
  ]),
];

describe.each([
  ["English", en],
  ["French", fr],
])("the test panel in %s", (_, texts) => {
  const read = (key: string) =>
    key
      .split(".")
      .reduce<unknown>(
        (at, k) => (at as Record<string, unknown> | undefined)?.[k],
        texts.cheat_panel,
      );

  it("has words for everything it can show", () => {
    expect(KEYS.filter((k) => typeof read(k) !== "string")).toEqual([]);
  });

  it("calls no two tools of a shelf the same", () => {
    for (const shelf of GALLERY) {
      const names = shelf.shows.map(([show]) => read(`show.${show}`));
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
