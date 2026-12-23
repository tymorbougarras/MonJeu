import { PlayerInfo, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyFieldUpdate,
  FIGHT_FIELDS,
  GameUpdateType,
  WALKER_FIELDS,
} from "@sovnation/engine-api/game/GameUpdates";
import { ArmyFieldExecution } from "@sovnation/engine/execution/ArmyFieldExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { armyField, returnTroopsAt } from "@sovnation/engine/game/ArmyField";
import type { Game, Player } from "@sovnation/engine/game/Game";
import { describe, expect, it } from "vitest";
import { setup } from "./util/Setup";
import { roundTrip } from "./util/Snapshot";

async function twoCountries(): Promise<{
  game: Game;
  me: Player;
  you: Player;
}> {
  const game = await setup("big_plains", { infiniteTroops: false });
  const add = (id: string) =>
    game.addPlayer(new PlayerInfo(id, PlayerType.Human, null, id));
  const [me, you] = [add("me"), add("you")];
  for (let y = 0; y < 200; y++) {
    for (let x = 0; x < 200; x++) {
      (x < 100 ? me : you).conquer(game.ref(x, y));
    }
  }
  while (game.inSpawnPhase()) game.executeNextTick();
  game.addExecution(new ArmyFieldExecution());
  game.executeNextTick();
  return { game, me, you };
}

function lastNews(game: Game, ticks: number): ArmyFieldUpdate {
  let last: ArmyFieldUpdate | undefined;
  for (let i = 0; i < ticks; i++) {
    const u = game.executeNextTick()[GameUpdateType.ArmyField];
    last = (u?.[0] as ArmyFieldUpdate | undefined) ?? last;
  }
  return last!;
}

describe("what the screens are told of the armies", () => {
  it("says where every group on the move is, how many and how fast", async () => {
    const { game, me } = await twoCountries();
    const field = armyField(game)!;
    me.addTroops(100_000);
    for (let i = 0; i < 10; i++) game.executeNextTick();
    field.orderMove(me, game.ref(20, 100), 50_000);
    const { walkers } = lastNews(game, 10);
    expect(walkers.length % WALKER_FIELDS).toBe(0);
    let men = 0;
    for (let i = 0; i < walkers.length; i += WALKER_FIELDS) {
      const [owner, column, cell, next, into, n, pace] = walkers.slice(i);
      if (owner !== me.smallID()) continue;
      expect(column).toBe(0);
      expect(field.cheb(cell, next)).toBeLessThanOrEqual(1);
      expect(into).toBeGreaterThanOrEqual(0);
      expect(into).toBeLessThanOrEqual(1);
      expect(pace).toBeGreaterThan(next === cell ? -1 : 0);
      men += n;
    }
    expect(men).toBeCloseTo(field.field(me).marching(), -2);
  });

  it("says how many of an attack fight, and where it is fought", async () => {
    const { game, me, you } = await twoCountries();
    returnTroopsAt(game, me, game.ref(98, 100), 400_000);
    returnTroopsAt(game, you, game.ref(102, 100), 50_000);
    game.addExecution(
      new AttackExecution(200_000, me, you.id(), null, true, game.ref(99, 100)),
    );
    const { columns, fights } = lastNews(game, 10);
    const [a] = me.outgoingAttacks();
    const c = columns.find((x) => x.attack === a.id())!;
    expect(c.owner).toBe(me.smallID());
    expect(c.target).toBe(you.smallID());
    expect(c.front + c.coming).toBeGreaterThan(100_000);
    expect(fights.length).toBeGreaterThan(0);
    expect(fights.length % FIGHT_FIELDS).toBe(0);
    expect(fights[1]).toBe(me.smallID());
    expect(fights[2]).toBe(you.smallID());
  });

  it("tells of a fight only where an attacker has come", async () => {
    const { game, me, you } = await twoCountries();
    returnTroopsAt(game, me, game.ref(10, 10), 400_000);
    returnTroopsAt(game, you, game.ref(102, 100), 50_000);
    game.addExecution(
      new AttackExecution(200_000, me, you.id(), null, true, game.ref(99, 100)),
    );
    for (let i = 0; i < 30; i++) {
      const { fights } = lastNews(game, 5);
      for (let k = 0; k < fights.length; k += FIGHT_FIELDS) {
        expect(fights[k + 3]).toBeGreaterThan(0);
      }
    }
  });

  it("tells of everybody at the first tick of a resumed game", async () => {
    const { game, me, you } = await twoCountries();
    me.addTroops(100_000);
    you.addTroops(100_000);
    for (let from = 0; from < 5; from++) {
      game.executeNextTick();
      const { restored } = await roundTrip(game, "big_plains");
      // It may be paused right after that one.
      const [u] = restored.executeNextTick()[
        GameUpdateType.ArmyField
      ] as ArmyFieldUpdate[];
      expect(new Set(u.owners)).toEqual(new Set([me.smallID(), you.smallID()]));
      const field = armyField(restored)!;
      const dark = u.cells.filter((_, i) => u.values[i] > 0);
      let cells = 0;
      for (const p of restored.players()) {
        for (const m of field.field(p).rest.values()) cells += m >= 64 ? 1 : 0;
      }
      expect(dark.length).toBeGreaterThan(cells * 0.8);
    }
  });
});
