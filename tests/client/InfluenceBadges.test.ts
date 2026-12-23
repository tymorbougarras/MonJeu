import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import {
  INFLUENCE_KINDS,
  type InfluenceKind,
} from "@sovnation/engine-api/game/Influences";
import { render } from "lit";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import en from "../../resources/lang/en.json";
import fr from "../../resources/lang/fr.json";
import { FleetWatch } from "../../src/client/hud/FleetWatch";
import {
  cardBadgeRow,
  type InfluenceBadge,
  ownBadgeRow,
} from "../../src/client/hud/InfluenceBadges";
import type { GameView, PlayerView } from "../../src/client/view";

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

describe("my fleet without a port", () => {
  const NEWS = {
    message: "events_display.fleet_without_port",
    playerID: 7,
    params: { seconds: 90 },
  };
  function sea() {
    const own: Record<string, number> = { [UnitType.Warship]: 1 };
    const now = { tick: 100, news: [NEWS] as (typeof NEWS)[] };
    const game = {
      ticks: () => now.tick,
      updatesSinceLastTick: () => ({
        [GameUpdateType.DisplayEvent]: now.news,
      }),
    } as unknown as GameView;
    const me = {
      smallID: () => 7,
      units: (...types: string[]) =>
        types.flatMap((t) => Array(own[t] ?? 0).fill(t)),
    } as unknown as PlayerView;
    const watch = new FleetWatch();
    return {
      own,
      now,
      at(tick: number, news: (typeof NEWS)[] = []) {
        Object.assign(now, { tick, news });
        return watch.badge(game, me);
      },
    };
  }

  it("counts down what is left, and says what to do", () => {
    const { at } = sea();
    expect(at(100, [NEWS])).toMatchObject({
      kind: "fleet",
      said: "1:30",
      total: 90,
      todo: "influence.todo_fleet",
    });
    expect(at(600)?.said).toBe("0:40");
    // Told again: the same countdown.
    expect(at(700, [{ ...NEWS, params: { seconds: 30 } }])).toMatchObject({
      said: "0:30",
      total: 90,
    });
    expect(at(1000)).toBeNull();
  });

  it("is over with a port, without a ship, and is nobody else's", () => {
    const one = sea();
    one.at(100, [NEWS]);
    one.own[UnitType.Port] = 1;
    expect(one.at(200)).toBeNull();
    one.own[UnitType.Port] = 0;
    expect(one.at(210)).toBeNull();
    const two = sea();
    two.at(100, [NEWS]);
    two.own[UnitType.Warship] = 0;
    expect(two.at(200)).toBeNull();
    expect(sea().at(100, [{ ...NEWS, playerID: 8 }])).toBeNull();
  });

  it("has its words in both languages", () => {
    for (const { influence } of [en, fr]) {
      for (const part of ["name", "under", "cope"] as const) {
        expect(influence[part].fleet, part).toBeTruthy();
      }
      expect(influence.todo_fleet).toBeTruthy();
    }
  });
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
