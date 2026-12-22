import { afterEach, describe, expect, it } from "vitest";
import en from "../../resources/lang/en.json";
import fr from "../../resources/lang/fr.json";
import { armyKeys } from "../../src/client/hud/HudKeys";
import { KEYBINDS_KEY, UserSettings } from "../../src/client/UserSettings";

function bind(keybinds: Record<string, unknown>) {
  localStorage.setItem(KEYBINDS_KEY, JSON.stringify(keybinds));
  (
    UserSettings as unknown as { cache: Map<string, string | null> }
  ).cache.clear();
}

describe("the army's keys in texts", () => {
  afterEach(() => bind({}));

  it("are G and H until the player changes them", () => {
    bind({});
    expect(armyKeys()).toEqual({ g: "G", h: "H" });
  });

  it("follow the player's own keys", () => {
    bind({ groundAttack: { value: "KeyJ", key: "j" } });
    expect(armyKeys()).toEqual({ g: "J", h: "H" });
  });

  it.each([en, fr])(
    "are never fixed letters in the texts that name them",
    (l) => {
      for (const text of [
        l.tutorial.step.army_g,
        l.win_modal.tip_army,
        l.operations.how_march,
        l.operations.armies_hint,
        l.events_display.army_massing,
        l.events_display.attack_no_troops_here,
      ]) {
        expect(text).toContain("{g}");
        expect(text).not.toMatch(/\b[GH]\b/);
      }
    },
  );
});
