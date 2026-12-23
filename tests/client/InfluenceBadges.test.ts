import {
  INFLUENCE_KINDS,
  type InfluenceKind,
} from "@sovnation/engine-api/game/Influences";
import { render } from "lit";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../resources/lang/en.json";
import fr from "../../resources/lang/fr.json";
import {
  cardBadgeRow,
  type InfluenceBadge,
  ownBadgeRow,
} from "../../src/client/hud/InfluenceBadges";

const badge = (kind: InfluenceKind): InfluenceBadge => ({
  id: 1,
  kind,
  icon: "inf-embargo",
  tone: "bad",
  left: 48,
  total: 90,
  said: "0:48",
  name: kind,
});

describe("what a country is under, told to whoever points at it", () => {
  const show = (what: unknown) => {
    const box = document.createElement("div");
    document.body.replaceChildren(box);
    render(what, box);
  };
  afterEach(() => document.body.replaceChildren());

  it("has its words for every effect, in both languages", () => {
    for (const { influence } of [en, fr]) {
      for (const kind of INFLUENCE_KINDS) {
        for (const part of ["name", "under", "cope", "on_them"] as const) {
          expect(influence[part][kind], `${part}.${kind}`).toBeTruthy();
        }
      }
    }
  });

  it("puts name, effect, advice and time left in the bubble", () => {
    show(ownBadgeRow([badge("embargo")]));
    const tip = document.querySelector("[role=tooltip]")!;
    expect(tip.querySelector("b")?.textContent).toBe("embargo");
    for (const said of ["ends_in", "under.embargo", "cope.embargo"]) {
      expect(tip.textContent).toContain(`influence.${said}`);
    }
  });

  it("names each effect in a card, and explains it where there is room", () => {
    show(cardBadgeRow([badge("bounty")]));
    expect(document.body.textContent).toContain("bounty");
    expect(document.querySelector("small")).toBeNull();
    show(cardBadgeRow([badge("bounty")], "them"));
    expect(document.querySelector("small")?.textContent).toBe(
      "influence.on_them.bounty",
    );
  });

  // The bubble was there from the start, cut off by a rule written for
  // something else that bore the same name.
  it("shares no class with the interface's small effects", () => {
    show(ownBadgeRow([badge("embargo")]));
    const effects = readFileSync("src/client/styles/da/effects.css", "utf8");
    for (const el of document.querySelectorAll("[class]")) {
      for (const name of el.classList) {
        expect(effects).not.toMatch(new RegExp(`\\.${name}(?![\\w-])`));
      }
    }
  });
});
