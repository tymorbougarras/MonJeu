import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import {
  ARMY_FIELD_CELL,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { bridgeDeck } from "@sovnation/engine-lib/game/BridgeRules";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { FRESH, LIVELY, NEARBY } from "../render/gl/effects/bridgeTimes";
import { setBed } from "../sound/CuePlayer";
import { span, type Ear } from "../sound/Ear";
import { PlaySoundEffectEvent } from "../sound/Sounds";
import { PauseGameIntentEvent } from "../Transport";
import type { GameView, PlayerView, UnitView } from "../view";

/** How much of the map a bridge covers, in tiles, and the least that is left
 *  of mine as long as some of it shows. */
const DECK = 14;
const MINE = 0.5;
/** Other people's wars pass over theirs lower. */
const OTHERS = 0.55;

/** What an attack sounds like on a bridge, from a patrol to a whole army. */
const PATROL = 0.4;
/** My own army goes over it when this much of its shade moves there in a
 *  tick: from a trickle to a crowd (0–255 a cell). */
const TRICKLE = 2;
const CROWD = 24;
/** How fast the ear follows a crossing, and how it dies away, a tick. */
const FOLLOWS = 0.3;
const LINGERS = 0.92;
/** Shut, it empties faster. */
const EMPTIES = 0.8;
/** The far bank taken, the rest of the attack still goes over for so long, in
 *  ticks. */
const FLOWS = 60;
/** So many of the tiles that changed hands in a tick are looked at. */
const LOOKS = 256;

interface Crossing {
  /** The middle of the deck. */
  middle: TileRef;
  /** The cells of the living army under the deck. */
  cells: ReadonlySet<number>;
  /** How dark my army is in them, and how much that changes in a tick. */
  shade: Map<number, number>;
  moves: number;
  /** The last attack over it, and when it still had a bank to take. */
  attack: { by: PlayerView; foe: PlayerView; tick: number } | null;
  /** When land last changed hands near by, and when those of its two banks
   *  last began to fight: without either, their war is elsewhere. */
  livelyAt: number;
  freshAt: number;
  fights: boolean;
  /** How crowded it sounds, 0–1. */
  crowd: number;
  /** Peace holds between its two banks: both barriers are down. Unknown until
   *  it is looked at once. */
  barred: boolean | null;
}

/**
 * An army on a military bridge: boots on hollow wood, for as long as an
 * attack goes over it, or my own army from one of my banks to the other. And
 * its barriers, when peace shuts it. The rest of what happens to a bridge
 * (built, struck, broken) is in SoundEffectController.
 */
export class BridgeSoundController implements Controller {
  private readonly bridges = new Map<number, Crossing>();
  private lit = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.eventBus.on(PauseGameIntentEvent, this.onPause);
  }

  dispose(): void {
    this.eventBus.off(PauseGameIntentEvent, this.onPause);
    this.hush();
  }

  private onPause = (e: PauseGameIntentEvent): void => {
    if (e.paused) this.hush();
  };

  private hush(): void {
    if (this.lit) setBed("bridge/crossed", 0);
    this.lit = false;
  }

  tick(): void {
    this.follow();
    if (this.bridges.size === 0) return this.hush();
    this.march();
    this.listen();
    let level = 0;
    let pan = 0;
    for (const [id, bridge] of this.bridges) {
      const unit = this.game.unit(id);
      const to = unit?.targetTile();
      if (unit === undefined || to === undefined) continue;
      const mine = this.isMine(unit.tile()) || this.isMine(to);
      const shut = unit.isUnderConstruction();
      this.watch(unit, to, bridge, mine);
      const crowd = shut ? 0 : this.crowd(unit, bridge);
      bridge.crowd =
        crowd > bridge.crowd
          ? bridge.crowd + (crowd - bridge.crowd) * FOLLOWS
          : Math.max(crowd, bridge.crowd * (shut ? EMPTIES : LINGERS));
      if (bridge.crowd < 0.02) continue;
      const at = this.ear.at(bridge.middle, {
        size: DECK,
        least: mine ? MINE : 0,
      });
      if (at === null) continue;
      const loud = bridge.crowd * at.gain * (mine ? 1 : OTHERS);
      level += loud;
      pan += loud * at.pan;
    }
    if (level < 0.02 || this.game.isCatchingUp()) return this.hush();
    setBed("bridge/crossed", Math.min(1, level), pan / level);
    this.lit = true;
  }

  /** The bridges that stand, as they come and go. */
  private follow(): void {
    for (const u of this.game.updatesSinceLastTick()?.[GameUpdateType.Unit] ??
      []) {
      if (u.unitType !== UnitType.MilitaryBridge) continue;
      if (!u.isActive) this.bridges.delete(u.id);
      else if (!this.bridges.has(u.id)) {
        const unit = this.game.unit(u.id);
        const to = unit?.targetTile();
        if (unit === undefined || to === undefined) continue;
        const deck = bridgeDeck(this.game, unit.tile(), to);
        this.bridges.set(u.id, {
          middle: deck[deck.length >> 1],
          cells: this.cells(deck),
          shade: new Map(),
          moves: 0,
          attack: null,
          livelyAt: -Infinity,
          freshAt: -Infinity,
          fights: false,
          crowd: 0,
          barred: null,
        });
      }
    }
  }

  private cells(deck: readonly TileRef[]): ReadonlySet<number> {
    const across = Math.ceil(this.game.width() / ARMY_FIELD_CELL);
    return new Set(
      deck.map(
        (t) =>
          Math.floor(this.game.y(t) / ARMY_FIELD_CELL) * across +
          Math.floor(this.game.x(t) / ARMY_FIELD_CELL),
      ),
    );
  }

  /** The barriers fall as peace is signed, and rise when it is over, as they
   *  are drawn (places/BridgeLife.ts). */
  private watch(
    unit: UnitView,
    to: TileRef,
    bridge: Crossing,
    mine: boolean,
  ): void {
    const barred = this.atPeace(unit.tile(), to);
    const was = bridge.barred;
    bridge.barred = barred;
    if (was === null || was === barred || unit.isUnderConstruction()) return;
    if (this.game.isCatchingUp()) return;
    const at = this.ear.at(bridge.middle, {
      size: DECK,
      least: mine ? MINE : 0,
    });
    if (at === null) return;
    const cue = barred ? "bridge/barred" : "bridge/reopen";
    this.eventBus.emit(new PlaySoundEffectEvent(cue, at));
  }

  private atPeace(one: TileRef, two: TileRef): boolean {
    const a = this.game.owner(one);
    const b = this.game.owner(two);
    if (a === b || !a.isPlayer() || !b.isPlayer()) return false;
    const [p, q] = [a as PlayerView, b as PlayerView];
    const now = this.game.ticks();
    return p.isAlliedWith(q) || p.peaceUntil(q) > now || q.peaceUntil(p) > now;
  }

  /** How much of my army's shade moves under each bridge. */
  private march(): void {
    for (const b of this.bridges.values()) b.moves *= LINGERS;
    const mine = this.game.myPlayer()?.smallID();
    const updates = this.game.updatesSinceLastTick();
    if (mine === undefined || !updates) return;
    for (const u of updates[GameUpdateType.ArmyField] ?? []) {
      for (let i = 0; i < u.cells.length; i++) {
        if (u.owners[i] === mine) {
          this.shade(u.cells[i], u.values[i], u.stepTicks);
        }
      }
    }
    for (const u of updates[GameUpdateType.ArmyPull] ?? []) {
      if (u.owner !== mine) continue;
      for (let i = 0; i < u.cells.length; i++) {
        this.shade(u.cells[i], u.values[i], 1);
      }
    }
  }

  private shade(cell: number, value: number, ticks: number): void {
    for (const b of this.bridges.values()) {
      if (!b.cells.has(cell)) continue;
      const before = b.shade.get(cell);
      b.shade.set(cell, value);
      if (before === undefined) continue;
      b.moves = Math.max(b.moves, Math.abs(value - before) / ticks);
    }
  }

  /** Near which bridges land changes hands. */
  private listen(): void {
    const { game } = this;
    const tiles = game.recentlyUpdatedTiles();
    const step = Math.max(1, Math.ceil(tiles.length / LOOKS));
    for (let i = 0; i < tiles.length; i += step) {
      const [x, y] = [game.x(tiles[i]), game.y(tiles[i])];
      for (const b of this.bridges.values()) {
        if (
          Math.abs(game.x(b.middle) - x) <= NEARBY &&
          Math.abs(game.y(b.middle) - y) <= NEARBY
        ) {
          b.livelyAt = game.ticks();
        }
      }
    }
  }

  /** How crowded an open bridge is. */
  private crowd(unit: UnitView, bridge: Crossing): number {
    const a = this.game.owner(unit.tile());
    const b = this.game.owner(unit.targetTile()!);
    if (!a.isPlayer() || !b.isPlayer()) return 0;
    const tick = this.game.ticks();
    const last = bridge.attack;
    if (a === b) {
      const rest =
        last?.by === a && tick - last.tick < FLOWS
          ? attackOn(last.by, last.foe)
          : 0;
      const mine = a === this.game.myPlayer();
      return Math.max(rest, mine ? span(bridge.moves, TRICKLE, CROWD) : 0);
    }
    const one = a as PlayerView;
    const other = b as PlayerView;
    const out = attackOn(one, other);
    const back = attackOn(other, one);
    const fights = out > 0 || back > 0;
    if (fights && !bridge.fights) bridge.freshAt = tick;
    bridge.fights = fights;
    if (tick - bridge.livelyAt >= LIVELY && tick - bridge.freshAt >= FRESH) {
      return 0;
    }
    if (fights) {
      const [by, foe] = out >= back ? [one, other] : [other, one];
      bridge.attack = { by, foe, tick };
    }
    return Math.max(out, back);
  }

  private isMine(tile: TileRef): boolean {
    const me = this.game.myPlayer();
    return me !== null && this.game.owner(tile) === me;
  }
}

/** What `by` throws at `foe`: 0 when it doesn't attack, else by the share of
 *  its army that goes. */
function attackOn(by: PlayerView, foe: PlayerView): number {
  let sent = 0;
  for (const a of by.outgoingAttacks()) {
    if (a.targetID === foe.smallID() && !a.retreating) sent += a.troops;
  }
  if (sent === 0) return 0;
  return PATROL + (1 - PATROL) * Math.sqrt(sent / (sent + by.troops()));
}
