import type { WonderUpdate } from "@sovnation/engine-api/game/GameUpdates";
import { WONDERS } from "@sovnation/engine-lib/game/Wonders";
import { render } from "lit";
import { sheetCard } from "../../src/client/hud/here/HereCard";
import { wonderSheet, WonderSpots } from "../../src/client/hud/WonderCard";
import type { Chronicler } from "../../src/client/story/Chronicler";
import { keepChronicler } from "../../src/client/story/Recorder";
import type { GameView } from "../../src/client/view";

const W = 4120;

function scene(wonders = true) {
  const player = (name: string) => ({
    isPlayer: () => true,
    displayName: () => name,
    territoryColor: () => ({ toRgbString: () => "rgb(1, 2, 3)" }),
    isFriendly: () => false,
  });
  const players = [null, player("Tunisia"), player("Italy")];
  const game = {
    config: () => ({ wonders: () => wonders }),
    width: () => W,
    x: (tile: number) => tile % W,
    y: (tile: number) => Math.floor(tile / W),
    ref: (x: number, y: number) => y * W + x,
    isValidCoord: () => true,
    isLand: () => true,
    ticks: () => 1000,
    myPlayer: () => players[1],
    playerBySmallID: (id: number) => players[id],
  } as unknown as GameView;
  const now = new Map<number, Partial<WonderUpdate>>();
  keepChronicler(game, {
    wonder: (n: number) => now.get(n),
  } as unknown as Chronicler);
  const card = (n: number) => {
    const at = document.createElement("div");
    const sheet = wonderSheet(game, n);
    render(sheetCard(sheet, [...sheet.lines, ...sheet.more], game), at);
    return at.querySelector(".sov-here") as HTMLElement;
  };
  return { game, now, card };
}

const fuji = WONDERS.findIndex((w) => w.key === "fuji");

describe("WonderSpots", () => {
  it("finds the monument from near, its coin from afar", () => {
    const spots = new WonderSpots(scene().game);
    const { x, y } = WONDERS[fuji];
    expect(spots.under(x, y, 4)).toBe(fuji);
    expect(spots.under(x + 40, y, 4)).toBeNull();
    // Farther tiles are nearer pixels.
    expect(spots.under(x + 14, y, 4)).toBeNull();
    expect(spots.under(x + 14, y, 0.5)).toBe(fuji);
  });

  it("finds none on a map that has none", () => {
    const { x, y } = WONDERS[fuji];
    const spots = new WonderSpots(scene(false).game);
    expect(spots.under(x, y, 4)).toBeNull();
  });
});

describe("the card of a wonder", () => {
  it("says whose it is and what it brings", () => {
    const { now, card } = scene();
    expect(card(fuji).textContent).toContain("wonder.nobody");
    now.set(fuji, { owner: 2, since: 400, held: false });
    const theirs = card(fuji);
    expect(theirs.dataset.relation).toBe("other");
    expect(theirs.textContent).toContain("Italy");
    expect(theirs.textContent).toContain("wonder.soon");
    now.set(fuji, { owner: 1, since: 100, held: true });
    const mine = card(fuji);
    expect(mine.dataset.relation).toBe("you");
    expect(mine.textContent).toContain("wonder.pays");
  });
});
