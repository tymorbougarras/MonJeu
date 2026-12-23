import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  GameUpdateType,
  type InfluenceUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import type {
  InfluenceKind,
  InfluenceOrder,
  InfluenceView,
} from "@sovnation/engine-api/game/Influences";
import type { Player } from "@sovnation/engine/game/Game";
import { EventBus } from "@sovnation/shared/EventBus";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  BOUNTY_SUMS,
  bountySum,
  giveInfluence,
  influenceDesk,
  influenceOrder,
  influenceStatus,
  nextBountySum,
  readInfluence,
} from "../../src/client/hud/Influence";
import {
  badgesKey,
  influenceBadges,
} from "../../src/client/hud/InfluenceBadges";
import { type OrderContext, placeOrder } from "../../src/client/hud/MapOrders";
import { InfluenceFrames } from "../../src/client/InfluenceFrames";
import { SendInfluenceIntentEvent } from "../../src/client/Transport";
import type { UIState } from "../../src/client/UIState";
import type { GameView, PlayerView } from "../../src/client/view";
import { world, World } from "../influence/InfluenceSetup";

/**
 * SovNation "Influence" on the screen, over the real engine: what the bar and
 * the pointer say before a click is what the engine then does.
 */
const { Human, Nation, Bot } = PlayerType;

let w: World;
let me: Player;
let them: Player;
let tribe: Player;
let asked: InfluenceOrder[];
let elapsed: number;
let game: GameView;

const views = new Map<Player, PlayerView>();
function viewOf(p: Player): PlayerView {
  let view = views.get(p);
  if (view === undefined) {
    view = {
      id: () => p.id(),
      smallID: () => p.smallID(),
      type: () => p.type(),
      isPlayer: () => true,
      isAlive: () => p.isAlive(),
      numTilesOwned: () => p.numTilesOwned(),
      displayName: () => p.id(),
      gold: () => p.gold(),
      isOnSameTeam: (o: PlayerView) => p.isOnSameTeam(w.game.player(o.id())),
      isMercenary: () => false,
      influence: () =>
        w.game.influences().shown(p.smallID(), p.type() === Human),
    } as unknown as PlayerView;
    views.set(p, view);
  }
  return view;
}

const myView = () => viewOf(me);
const tileOf = (p: Player): TileRef => [...p.tiles()].sort((a, b) => a - b)[0];

function context(ui: Partial<UIState> = {}): OrderContext {
  const sent: object[] = [];
  const eventBus = new EventBus();
  eventBus.emit = (event: object) => void sent.push(event);
  return {
    game,
    me: myView(),
    ui: { attackRatio: 0.3, strikeArmed: null, ...ui } as UIState,
    eventBus,
    sent,
  } as unknown as OrderContext & { sent: object[] };
}

/** What is said of `tile` once the engine has answered. */
async function reading(kind: InfluenceKind, tile: TileRef, ctx = context()) {
  readInfluence(ctx, kind, tile);
  await vi.waitFor(() => {
    const reading = readInfluence(ctx, kind, tile);
    expect(reading.refusal !== null || reading.detail !== null).toBe(true);
  });
  return readInfluence(ctx, kind, tile);
}

beforeEach(async () => {
  views.clear();
  w = await world([
    ["me", Human, 40],
    ["them", Nation, 60],
    ["tribe", Bot, 30],
  ]);
  [me, them, tribe] = w.players;
  asked = [];
  elapsed = 3600;
  game = {
    ticks: () => w.game.ticks(),
    elapsedGameSeconds: () => elapsed,
    inSpawnPhase: () => false,
    config: () => w.game.config(),
    myPlayer: () => myView(),
    isLand: (t: TileRef) => w.game.isLand(t),
    isImpassable: (t: TileRef) => w.game.isImpassable(t),
    owner: (t: TileRef) => {
      const owner = w.game.owner(t);
      return owner.isPlayer() ? viewOf(owner as Player) : owner;
    },
    playerBySmallID: (id: number) => {
      const p = w.game.playerBySmallID(id);
      return p.isPlayer() ? viewOf(p as Player) : p;
    },
    playerViews: () => w.players.map(viewOf),
    armyViews: () => w.players.map(viewOf),
    updatesSinceLastTick: () => null,
    worker: {
      influenceAims: async (id: string, orders: InfluenceOrder[]) => {
        asked.push(...orders);
        return orders.map((o) => {
          const on = o.target === null ? undefined : w.game.player(o.target);
          return w.aim(w.game.player(id), o.kind, {
            on,
            tile: o.tile ?? undefined,
            gold: o.gold,
          });
        });
      },
    },
  } as unknown as GameView;
});

describe("aiming", () => {
  test("the sum shown is the sum taken", async () => {
    const said = await reading("embargo", tileOf(them));
    expect(said.refusal).toBeNull();
    const aim = w.aim(me, "embargo", { on: them });
    const before = me.gold();
    w.order(me, "embargo", { on: them });
    expect(Number(before - me.gold())).toBe(aim.price);
    expect(said).toMatchObject({
      title: { key: "embargo", params: { name: "them" } },
    });
  });

  test("nobody to aim at: said without asking the engine", () => {
    const ctx = context();
    const why = (tile: TileRef) => readInfluence(ctx, "bounty", tile).refusal;
    expect(why(tileOf(me))?.key).toBe("own_land_strike");
    expect(why(tileOf(tribe))?.key).toBe("inf_no_target");
    expect(asked).toEqual([]);
  });

  test("a bounty in hand asks for the sum picked", async () => {
    const ctx = context({ bountyGold: 1_000_000 });
    const said = await reading("bounty", tileOf(them), ctx);
    expect(asked[0]).toMatchObject({ target: "them", gold: 1_000_000 });
    expect(said).toMatchObject({
      refusal: null,
      // What the go-betweens leave of it.
      detail: { params: { gold: "900K", percent: 20 } },
    });
  });

  test("why it can't be done comes from the engine", async () => {
    const said = await reading("cyberattack", tileOf(them));
    expect(said.refusal?.key).toBe("inf_nothing_to_stop");
    them.buildUnit(UnitType.City, tileOf(them), {});
    await vi.waitFor(() =>
      expect(
        readInfluence(context(), "cyberattack", tileOf(them)).refusal,
      ).toBeNull(),
    );
  });
});

describe("ordering", () => {
  const sentBy = (ctx: OrderContext) =>
    (ctx as unknown as { sent: object[] }).sent;

  test("the order that leaves is the one that was read, then the hand is free", async () => {
    const ctx = context({ strikeArmed: "embargo" });
    const order = influenceOrder(myView(), ctx.ui, "embargo", "them", 5);
    expect(order.tile).toBeNull();
    expect(await giveInfluence(ctx, order)).toBe(true);
    expect(sentBy(ctx)[0]).toEqual(
      new SendInfluenceIntentEvent({ type: "influence", ...order }),
    );
    expect(ctx.ui.strikeArmed).toBeNull();
  });

  test("a refused one stays in hand and sends nothing", async () => {
    const ctx = context({ strikeArmed: "cyberattack" });
    const order = influenceOrder(myView(), ctx.ui, "cyberattack", "them", 5);
    expect(await giveInfluence(ctx, order)).toBe(false);
    expect(sentBy(ctx)).toEqual([]);
    expect(ctx.ui.strikeArmed).toBe("cyberattack");
  });
});

describe("orders that would surprise", () => {
  const sentBy = (ctx: OrderContext) =>
    (ctx as unknown as { sent: object[] }).sent.filter(
      (e) => e instanceof SendInfluenceIntentEvent,
    );
  const orderOf = (ctx: OrderContext, kind: InfluenceKind) =>
    influenceOrder(myView(), ctx.ui, kind, "them", tileOf(them));

  test("a second click while the engine is asked gives nothing more", async () => {
    const ctx = context({ strikeArmed: "embargo" });
    const order = orderOf(ctx, "embargo");
    const given = await Promise.all([
      giveInfluence(ctx, order),
      giveInfluence(ctx, order),
    ]);
    expect(given).toEqual([true, false]);
    expect(sentBy(ctx)).toHaveLength(1);
  });

  test("in a pause, the same one waits for the first to leave", async () => {
    const ctx = context();
    expect(await giveInfluence(ctx, orderOf(ctx, "embargo"))).toBe(true);
    // No tick goes by: the engine still answers the first price.
    expect(await giveInfluence(ctx, orderOf(ctx, "embargo"))).toBe(false);
    expect(sentBy(ctx)).toHaveLength(1);
    // The next ones only count on the gold that is left.
    const { price } = w.aim(me, "embargo", { on: them });
    me.setGold(BigInt(price + 1_000_000));
    ctx.ui.bountyGold = 1_000_000;
    const bounty = orderOf(ctx, "bounty");
    expect(await giveInfluence(ctx, bounty)).toBe(true);
    expect(await giveInfluence(ctx, bounty)).toBe(false);
    expect(sentBy(ctx)).toHaveLength(2);
    // Carried out: the engine alone decides again.
    me.setGold(20_000_000n);
    w.run(10);
    expect(await giveInfluence(ctx, bounty)).toBe(true);
  });

  test("the list closes with the order given from it", async () => {
    const ctx = context({ strikeArmed: "embargo", buildCategory: 9 as never });
    await giveInfluence(ctx, orderOf(ctx, "embargo"));
    expect(ctx.ui.buildCategory).toBeNull();
  });

  test("a click on another country than the one named only changes it", async () => {
    const ctx = context({ strikeArmed: "bounty", influenceTarget: "tribe" });
    expect(readInfluence(ctx, "bounty", tileOf(them))).toMatchObject({
      refusal: null,
      title: { key: "influence_instead", params: { name: "them" } },
    });
    placeOrder(ctx, "bounty", tileOf(them));
    expect(ctx.ui.influenceTarget).toBe("them");
    expect(sentBy(ctx)).toHaveLength(0);
    placeOrder(ctx, "bounty", tileOf(them));
    await vi.waitFor(() => expect(sentBy(ctx)).toHaveLength(1));
  });

  test("what is under the pointer is not what the bar says of the order", async () => {
    const lost = [...me.tiles()].sort((a, b) => b - a).slice(0, 1_500);
    for (const tile of lost) them.conquer(tile);
    const bar = () => influenceStatus(game, myView(), "guerrilla").state;
    bar();
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
    await vi.waitFor(() => expect(bar()).toBe("ready"));
    // Far from what was lost: refused there, still ready in the bar.
    const far = await reading("guerrilla", tileOf(me));
    expect(far.refusal?.key).toBe("inf_nothing_lost");
    expect(bar()).toBe("ready");
  });

  test("a small country's whole land is the most there is to take", async () => {
    for (const tile of [...them.tiles()].slice(40)) tribe.conquer(tile);
    const said = await reading("bounty", tileOf(them));
    if (said.refusal !== null) throw new Error(said.refusal.key);
    expect(said.detail?.params?.percent).toBeLessThanOrEqual(100);
  });
});

describe("the bar", () => {
  test("the truce closes what is aimed at others, and says until when", () => {
    elapsed = 0;
    vi.spyOn(w.game.config(), "spawnImmunityDuration").mockReturnValue(600);
    const status = influenceStatus(game, myView(), "bounty");
    expect(status).toMatchObject({ state: "locked", block: "truce" });
    expect(status.seconds).toBeGreaterThan(0);
  });

  test("ready, too poor, then dearer once it was used", () => {
    expect(influenceStatus(game, myView(), "embargo").state).toBe("ready");
    const first = influenceStatus(game, myView(), "embargo").price;
    w.order(me, "embargo", { on: them });
    expect(influenceStatus(game, myView(), "embargo").price).toBeGreaterThan(
      first,
    );
    me.setGold(1_000n);
    expect(influenceStatus(game, myView(), "embargo").state).toBe("poor");
  });

  test("mobilization needs a city, and says so", async () => {
    influenceStatus(game, myView(), "mobilization");
    await vi.waitFor(() =>
      expect(influenceStatus(game, myView(), "mobilization")).toMatchObject({
        state: "locked",
        block: "no_city",
      }),
    );
  });

  test("a bounty's sums go round among those I can pay", () => {
    const ui = {} as UIState;
    me.setGold(600_000n);
    const seen: number[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push(bountySum(myView(), ui));
      ui.bountyGold = nextBountySum(myView(), ui);
    }
    expect(seen).toEqual([250_000, 500_000, 100_000, 250_000]);
    ui.bountyGold = 5_000_000;
    expect(bountySum(myView(), ui)).toBe(500_000);
    expect(BOUNTY_SUMS[0]).toBe(100_000);
  });
});

test("questions asked while one is out leave together, the last place only", async () => {
  const desk = influenceDesk(game);
  const at = (tile: number) =>
    influenceOrder(myView(), {} as UIState, "mercenaries", "them", tile);
  for (let tile = 0; tile < 40; tile++) desk.read(at(tile));
  await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0));
  expect(asked.map((o) => o.tile)).toEqual([39]);
});

describe("what a country is under", () => {
  test("the bounty shows its gold, the others the time left", () => {
    w.order(me, "embargo", { on: them });
    w.order(me, "bounty", { on: them, gold: 1_000_000 });
    w.run(100);
    const badges = influenceBadges(game, viewOf(them));
    expect(badges.map((b) => [b.kind, b.tone])).toEqual([
      ["embargo", "bad"],
      ["bounty", "bad"],
    ]);
    expect(badges[1].said).toBe("900K");
    expect(badges[0].left).toBeLessThan(90);
    const before = badgesKey(badges);
    w.run(20);
    expect(badgesKey(influenceBadges(game, viewOf(them)))).not.toBe(before);
  });
});

describe("what the map draws", () => {
  const news = (event: InfluenceUpdate["event"], id: number) => ({
    [GameUpdateType.Influence]: [
      { type: GameUpdateType.Influence, event, id } as InfluenceUpdate,
    ],
  });

  test("the list comes only when it changed; one that is over lingers", () => {
    const frames = new InfluenceFrames();
    expect(frames.next(game)).toBeNull();
    w.order(me, "embargo", { on: them });
    const [shown] = frames.next(game)!;
    expect(shown).toMatchObject({
      kind: "embargo",
      target: them.smallID(),
      yours: true,
      endedTick: null,
    });
    expect(frames.next(game)).toBeNull();
    const on: InfluenceView[] = viewOf(them).influence()!.on;
    game.updatesSinceLastTick = () => news("ended", on[0].id) as never;
    expect(frames.next(game)![0].endedTick).toBe(w.game.ticks());
    game.updatesSinceLastTick = () => null;
  });

  test("a guerrilla against hired soldiers, who are no country", () => {
    const frames = new InfluenceFrames();
    const rises = { id: 9, kind: "guerrilla", since: 5, until: 605, tile: 7 };
    const on = [{ ...rises, other: 1, progress: 0, pot: 0 }];
    const army = { smallID: () => 44, influence: () => shown };
    const shown = { on, own: [] };
    game.armyViews = () => [army as unknown as PlayerView];
    const news = { type: GameUpdateType.Influence, event: "began", id: 9 };
    game.updatesSinceLastTick = () =>
      ({ [GameUpdateType.Influence]: [{ ...news, tiles: [7, 8] }] }) as never;
    const drawn = { kind: "guerrilla", target: 44, tiles: [7, 8] };
    expect(frames.next(game)).toMatchObject([drawn]);
  });

  test("someone else's never says it is theirs", () => {
    const frames = new InfluenceFrames();
    w.order(them, "bounty", { on: me, gold: 1_000_000 });
    w.run(100);
    const [bounty] = frames.next(game)!;
    expect(bounty).toMatchObject({ kind: "bounty", yours: false, other: 0 });
    expect(bounty.pot).toBe(900_000);
    expect(w.game.owner(bounty.tile!)).toBe(me);
  });
});
