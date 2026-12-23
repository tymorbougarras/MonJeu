import {
  EventBus,
  type EventConstructor,
  type GameEvent,
} from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import type { Ear } from "../sound/Ear";
import { PlaySoundEffectEvent, type SoundEffect } from "../sound/Sounds";
import {
  CancelAttackIntentEvent,
  CancelBoatIntentEvent,
  MoveWarshipIntentEvent,
  PauseGameIntentEvent,
  SendAirliftIntentEvent,
  SendAllianceExtensionIntentEvent,
  SendAllianceRequestIntentEvent,
  SendArmyIntentEvent,
  SendAttackIntentEvent,
  SendGarrisonIntentEvent,
  SendInfluenceIntentEvent,
  SendSpawnIntentEvent,
  SendFleetIntentEvent,
  SendStrikeIntentEvent,
  SendTargetPlayerIntentEvent,
} from "../Transport";
import type { GameView } from "../view";

/** The orders of the Operations board, each with the arm that sets off. */
const OPERATIONS: Record<SendStrikeIntentEvent["intent"]["type"], SoundEffect> =
  {
    coastal_strike: "order/op-salvo",
    bomb_run: "order/op-bombers",
    saturation: "order/op-saturation",
    landing: "order/op-landing",
    air_assault: "order/op-assault",
  };

/**
 * What the player orders, heard as it leaves: the engine answers a moment
 * later, and an order that says nothing until then feels lost.
 *
 * What an order makes (a boat, a plane, a building, a bomb) is heard when it
 * appears, in SoundEffectController.
 */
export class OrderSoundController implements Controller {
  private readonly off: (() => void)[] = [];
  /** Unknown until it changes: a saved game opens as it was left. */
  private paused: boolean | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.on(SendAttackIntentEvent, (e) =>
      this.order(
        // Nobody's land has no id.
        e.targetID === null ? "order/expand" : "order/attack",
        e.frontTile,
      ),
    );
    this.on(CancelAttackIntentEvent, () => this.order("order/retreat"));
    this.on(CancelBoatIntentEvent, () => this.order("order/retreat"));
    this.on(MoveWarshipIntentEvent, (e) => this.order("order/ships", e.tile));
    this.on(SendFleetIntentEvent, ({ intent }) =>
      this.order(
        intent.type === "fleet_change" ? "order/retreat" : "order/ships",
        intent.type === "fleet_order" ? intent.tile : null,
      ),
    );
    this.on(SendStrikeIntentEvent, (e) =>
      this.order(OPERATIONS[e.intent.type]),
    );
    this.on(SendAirliftIntentEvent, () => this.order("order/airlift"));
    this.on(SendArmyIntentEvent, (e) => {
      // With a step it is key G, heard by its boots (sound/MarchSound.ts).
      if (e.hold === undefined) this.order("order/defend", e.tile);
    });
    this.on(SendInfluenceIntentEvent, (e) =>
      // Mercenaries sent home are called back like any attack.
      this.order(
        e.intent.type === "influence" ? "order/influence" : "order/retreat",
      ),
    );
    this.on(SendTargetPlayerIntentEvent, () => this.order("order/target"));
    this.on(SendGarrisonIntentEvent, () => this.order("order/rally"));
    this.on(SendSpawnIntentEvent, (e) => this.order("order/spawn", e.tile));
    this.on(SendAllianceRequestIntentEvent, (e) => {
      // Saying yes to theirs has its own sound, where it is said.
      if (!e.recipient.isRequestingAllianceWith(e.requestor)) {
        this.order("ui/confirm");
      }
    });
    this.on(SendAllianceExtensionIntentEvent, () => this.order("ui/confirm"));
    this.on(PauseGameIntentEvent, (e) => {
      if (e.paused === this.paused) return;
      this.paused = e.paused;
      this.play(e.paused ? "state/pause" : "state/resume");
    });
  }

  dispose(): void {
    for (const off of this.off) off();
    this.off.length = 0;
  }

  private on<T extends GameEvent>(
    type: EventConstructor<T>,
    heard: (event: T) => void,
  ): void {
    this.eventBus.on(type, heard);
    this.off.push(() => this.eventBus.off(type, heard));
  }

  /** Spectators give no orders. `tile`: on its side, as loud as the rest,
   *  since it answers the hand and not the map. */
  private order(cue: SoundEffect, tile: number | null = null): void {
    if (this.game.myPlayer() === null) return;
    const at = tile === null ? null : this.ear.at(tile, { always: 1 });
    this.play(cue, at?.pan);
  }

  private play(cue: SoundEffect, pan?: number): void {
    this.eventBus.emit(
      new PlaySoundEffectEvent(cue, pan === undefined ? undefined : { pan }),
    );
  }
}
