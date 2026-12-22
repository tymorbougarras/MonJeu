import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { render } from "lit";
import { PlayerInfoOverlay } from "../../src/client/hud/layers/PlayerInfoOverlay";
import type { Hero } from "../../src/client/story/Chronicle";
import type { Chronicler } from "../../src/client/story/Chronicler";
import { keepChronicler } from "../../src/client/story/Recorder";
import type { GameView, UnitView } from "../../src/client/view";

/** The hover card of a warship that sank what `hero` says. */
function card(hero: Partial<Hero> | undefined): string {
  const owner = {
    displayName: () => "France",
    territoryColor: () => ({ toRgbString: () => "rgb(1, 2, 3)" }),
  };
  const game = { myPlayer: () => null } as unknown as GameView;
  keepChronicler(game, { hero: () => hero } as unknown as Chronicler);
  const overlay = new PlayerInfoOverlay();
  overlay.game = game;
  const ship = {
    id: () => 7,
    type: () => UnitType.Warship,
    owner: () => owner,
    hasHealth: () => false,
    targetUnitId: () => undefined,
    targetTile: () => undefined,
  } as unknown as UnitView;
  const at = document.createElement("div");
  render(
    (
      overlay as unknown as { renderUnitInfo(u: UnitView): unknown }
    ).renderUnitInfo(ship),
    at,
  );
  return at.textContent!.replace(/\s+/g, " ").trim();
}

describe("the card of a ship", () => {
  it("is what it always was for one that sank nobody", () => {
    expect(card(undefined)).toBe("unit_type.warship France");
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
