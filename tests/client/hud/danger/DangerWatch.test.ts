import { MessageType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { describe, expect, it } from "vitest";
import en from "../../../../resources/lang/en.json";
import { DangerWatch } from "../../../../src/client/hud/danger/DangerWatch";
import type { GameView } from "../../../../src/client/view";

interface Attack {
  id: string;
  attackerID: number;
  targetID: number;
  troops: number;
  retreating: boolean;
}

/** A game as DangerWatch reads it: we are country 1. */
class World {
  now = 1000;
  alive = true;
  incoming: Attack[] = [];
  outgoing: Attack[] = [];
  updates: Partial<Record<GameUpdateType, unknown[]>> = {};
  readonly watch = new DangerWatch();
  readonly me = {
    isAlive: () => this.alive,
    smallID: () => 1,
    troops: () => 1000,
    incomingAttacks: () => this.incoming,
    outgoingAttacks: () => this.outgoing,
  };
  private player(id: number) {
    return {
      id,
      isPlayer: () => true,
      type: () => (id === 9 ? PlayerType.Bot : PlayerType.Nation),
      nameLocation: () => ({ x: id * 10, y: 20 }),
    };
  }
  private readonly game = {
    ticks: () => this.now,
    myPlayer: () => this.me,
    playerBySmallID: (id: number) => (id === 1 ? this.me : this.player(id)),
    updatesSinceLastTick: () => this.updates,
    isValidCoord: () => true,
    ref: (x: number, y: number) => y * 1000 + x,
    unit: (id: number) =>
      id === 5
        ? {
            owner: () => this.player(3),
            tile: () => 111,
            targetTile: () => 222,
          }
        : undefined,
  } as unknown as GameView;

  kinds(): string[] {
    return this.threats().map((t) => t.kind);
  }
  threats() {
    const out = this.watch.tick(this.game);
    this.updates = {};
    return out;
  }
  notice(message: string, playerID = 1) {
    this.updates = {
      [GameUpdateType.DisplayEvent]: [
        { message, playerID, focusPlayerID: 3, focusTile: 77 },
      ],
    };
  }
  attackBy(attackerID: number, troops = 500, id = "a") {
    return { id, attackerID, targetID: 1, troops, retreating: false };
  }
}

describe("DangerWatch", () => {
  it.each([
    ["landing_incoming", "landing"],
    ["salvo_incoming", "strike"],
    ["bombers_incoming", "strike"],
    ["assault_incoming", "airborne"],
    ["airlift_incoming", "airborne"],
    ["guerrilla_on_you", "attack"],
    ["bridge_toward_you", "attack"],
    ["port_blockaded", "fleet"],
    ["enemy_carrier_near", "fleet"],
  ])("knows %s for a %s, and where", (message, kind) => {
    // The notice still exists under that name.
    expect((en.events_display as Record<string, string>)[message]).toBeTruthy();
    const world = new World();
    world.notice(`events_display.${message}`);
    const [threat] = world.threats();
    expect(threat).toMatchObject({
      kind,
      place: 77,
      by: { id: 3 },
      said: `events_display.${message}`,
    });
  });

  it.each([
    [MessageType.NUKE_INBOUND, "nuke"],
    [MessageType.HYDROGEN_BOMB_INBOUND, "nuke"],
    [MessageType.MIRV_INBOUND, "mirv"],
  ])("tells a bomb on its way (%s)", (messageType, kind) => {
    const world = new World();
    world.updates = {
      [GameUpdateType.UnitIncoming]: [
        { unitID: 5, message: "", messageType, playerID: 1 },
      ],
    };
    expect(world.threats()).toMatchObject([{ kind, from: 111, place: 222 }]);
  });

  it("puts the bomb before the landing", () => {
    const world = new World();
    world.notice("events_display.landing_incoming");
    world.updates[GameUpdateType.UnitIncoming] = [
      {
        unitID: 5,
        message: "",
        messageType: MessageType.MIRV_INBOUND,
        playerID: 1,
      },
    ];
    expect(world.kinds()).toEqual(["mirv", "landing"]);
  });

  it("doesn't take fighters rising, or a bridge, for the army's attack", () => {
    const world = new World();
    for (const message of ["guerrilla_on_you", "bridge_toward_you"]) {
      world.notice(`events_display.${message}`);
      expect(world.kinds()).toEqual(["attack"]);
      // The same again, at once: that one is known.
      world.notice(`events_display.${message}`);
      expect(world.kinds()).toEqual([]);
    }
    world.notice("events_display.mercenaries_on_you");
    expect(world.kinds()).toEqual(["attack"]);
  });

  it("ignores what is meant for others", () => {
    const world = new World();
    world.notice("events_display.landing_incoming", 2);
    expect(world.kinds()).toEqual([]);
  });

  it("does not light up again at once for the same danger", () => {
    const world = new World();
    world.notice("events_display.salvo_incoming");
    expect(world.kinds()).toEqual(["strike"]);
    world.now += 10;
    world.notice("events_display.bombers_incoming");
    expect(world.kinds()).toEqual([]);
    world.now += 100;
    world.notice("events_display.bombers_incoming");
    expect(world.kinds()).toEqual(["strike"]);
  });

  it("announces a serious attack once, from where the country is", () => {
    const world = new World();
    world.incoming = [world.attackBy(3)];
    expect(world.threats()).toMatchObject([{ kind: "attack", from: 20030 }]);
    world.now += 500;
    expect(world.kinds()).toEqual([]);
  });

  it("announces an attack that began small once more have joined it", () => {
    const world = new World();
    world.incoming = [world.attackBy(3, 100)];
    expect(world.kinds()).toEqual([]);
    world.now += 5;
    world.incoming = [world.attackBy(3, 600)];
    expect(world.kinds()).toEqual(["attack"]);
    world.now += 500;
    expect(world.kinds()).toEqual([]);
  });

  it.each([
    ["a small one", (w: World) => w.attackBy(3, 150)],
    ["one by a tribe", (w: World) => w.attackBy(9)],
    [
      "one already retreating",
      (w: World) => ({ ...w.attackBy(3), retreating: true }),
    ],
  ])("says nothing of %s", (_, attack) => {
    const world = new World();
    world.incoming = [attack(world)];
    expect(world.kinds()).toEqual([]);
  });

  it("says nothing of an attack we asked for", () => {
    const world = new World();
    world.outgoing = [{ ...world.attackBy(1, 300, "ours"), targetID: 3 }];
    world.kinds();
    world.outgoing = [];
    world.now += 100;
    world.incoming = [world.attackBy(3)];
    expect(world.kinds()).toEqual([]);
  });

  it("is quiet once we are out of the game", () => {
    const world = new World();
    world.alive = false;
    world.incoming = [world.attackBy(3)];
    world.notice("events_display.landing_incoming");
    expect(world.kinds()).toEqual([]);
  });
});
