import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { PurseController } from "../../../src/client/controllers/PurseController";
import { onUiFx } from "../../../src/client/sovnation/fx/UiFx";
import { BuildUnitIntentEvent } from "../../../src/client/Transport";
import type { GameView } from "../../../src/client/view";

describe("the player's purse", () => {
  const seen: string[] = [];
  let gold = 1_000_000;
  let earned = 0;
  let updates: Record<number, unknown[]> = {};
  let bus: EventBus;
  let purse: PurseController;
  let off: (() => void)[] = [];

  const game = {
    myPlayer: () => ({
      id: () => "me",
      isAlive: () => true,
      gold: () => gold,
      goldEarned: () => earned,
    }),
    inSpawnPhase: () => false,
    updatesSinceLastTick: () => updates,
  } as unknown as GameView;
  const tick = (now: number, more: Record<number, unknown[]> = {}) => {
    gold = now;
    updates = more;
    purse.tick();
  };
  const bonus = (sum: number, player = "me") => ({
    [GameUpdateType.BonusEvent]: [{ player, gold: sum, tile: 0, troops: 0 }],
  });
  const said = () => document.querySelector("#sov-fx span")?.textContent;

  beforeEach(() => {
    vi.useFakeTimers();
    document.documentElement.dataset.da = "atlas";
    document.body.innerHTML = `
      <sov-top-stats><span class="sov-nation-gold"></span></sov-top-stats>
      <unit-display>
        <div data-category="economy"></div>
        <div data-unit="city"></div>
      </unit-display>`;
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      el.getBoundingClientRect = () => new DOMRect(0, 0, 100, 40);
      Object.defineProperty(el, "offsetWidth", { value: 100 });
    }
    seen.length = 0;
    gold = 1_000_000;
    bus = new EventBus();
    purse = new PurseController(game, bus);
    off = [purse.init(), onUiFx((kind) => seen.push(kind))];
    tick(1_000_000);
  });

  afterEach(() => {
    for (const stop of off) stop();
    vi.runAllTimers();
    document.body.innerHTML = "";
    vi.useRealTimers();
  });

  it("says nothing of the regular income", () => {
    tick(1_004_000);
    tick(1_008_000);
    expect(seen).toEqual([]);
  });

  it("shows a sum that comes in, and only the player's", () => {
    tick(1_100_000, bonus(100_000));
    expect(seen).toEqual(["gain"]);
    expect(said()).toBe("+100K");
    vi.advanceTimersByTime(5000);
    tick(1_100_000, bonus(500_000, "them"));
    expect(seen).toEqual(["gain"]);
  });

  it("adds up what comes close together, and keeps quiet about crumbs", () => {
    tick(1_050_000, bonus(50_000));
    tick(1_080_000, bonus(30_000));
    tick(1_110_000, bonus(30_000));
    expect(seen).toEqual(["gain"]);
    vi.advanceTimersByTime(2000);
    tick(1_110_000);
    expect(seen).toEqual(["gain", "gain"]);
    vi.advanceTimersByTime(5000);
    tick(1_111_000, bonus(1000));
    expect(seen).toHaveLength(2);
  });

  it("marks what was bought once it is paid", () => {
    bus.emit(new BuildUnitIntentEvent(UnitType.City, 0));
    tick(1_000_500);
    expect(seen).toEqual([]);
    earned += 700;
    tick(876_200);
    expect(seen).toEqual(["bought", "spend"]);
    // The price, whatever came in on the same tick.
    expect(said()).toBe("−125K");
  });

  it("starts over after a death or a new game", () => {
    const alive = game.myPlayer;
    (game as { myPlayer: unknown }).myPlayer = () => null;
    tick(0);
    (game as { myPlayer: unknown }).myPlayer = alive;
    tick(200_000);
    expect(seen).toEqual([]);
  });
});
