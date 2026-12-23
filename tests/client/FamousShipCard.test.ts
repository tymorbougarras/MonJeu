import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { render } from "lit";
import { sheetCard } from "../../src/client/hud/here/HereCard";
import { moverSheet } from "../../src/client/hud/here/Movers";
import type { Hero } from "../../src/client/story/Chronicle";
import type { Chronicler } from "../../src/client/story/Chronicler";
import { keepChronicler } from "../../src/client/story/Recorder";
import { country, fakeGame, fakeUnit, lookAt } from "./here/scene";

/** The hover card of a warship that sank what `hero` says. */
function card(hero: Partial<Hero> | undefined): string {
  const game = fakeGame();
  keepChronicler(game, { hero: () => hero } as unknown as Chronicler);
  const ship = fakeUnit(UnitType.Warship, country("France"), 9, 9);
  const sheet = moverSheet(ship, lookAt(game, 9, 9));
  const at = document.createElement("div");
  render(sheetCard(sheet, [...sheet.lines, ...sheet.more], game), at);
  return at.textContent!.replace(/\s+/g, " ").trim();
}

describe("the card of a ship", () => {
  it("is what it always was for one that sank nobody", () => {
    expect(card(undefined)).toBe(
      "unit_type.warship France here.ship.on_watch here.ship.guns",
    );
  });

  it("counts what it sank, before it has a name", () => {
    const text = card({ sunk: 1, transports: 2, name: null });
    expect(text).toMatch(/^unit_type\.warship France/);
    expect(text).toContain("unit_info.sunk");
    expect(text).toContain("unit_info.boats_sunk");
  });

  it("is headed by the name it earned", () => {
    const text = card({ sunk: 4, transports: 0, name: "Surcouf" });
    expect(text).toMatch(/^Surcouf unit_type\.warship France/);
    expect(text).not.toContain("boats_sunk");
  });
});
