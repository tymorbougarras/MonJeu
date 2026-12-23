/**
 * DangerWatch — which danger the last tick announced, and where it is. Reads
 * the game's own messages and the attacks under way; draws nothing.
 */

import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { MessageType, PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { GameEvent } from "@sovnation/shared/EventBus";
import type { GameView, PlayerView } from "../../view";
import type { DangerKind } from "./DangerArt";

export interface Threat {
  kind: DangerKind;
  /** Who is behind it, when known. */
  by: PlayerView | null;
  /** The place threatened, and where the threat stands now. */
  place: TileRef | null;
  from: TileRef | null;
  /** The message that announces it, by its key, when there is one: a salvo
   *  and a bomber are the same drawing, not the same sound. */
  said?: string;
}

/** A danger lights up now: sounds start on the same frame. */
export class DangerEvent implements GameEvent {
  constructor(
    public readonly threat: Threat,
    /** Where it lights the edge: -1 on the left of the screen … 1. */
    public readonly side = 0,
  ) {}
}

const NUKES: ReadonlyMap<MessageType, DangerKind> = new Map([
  [MessageType.NUKE_INBOUND, "nuke"],
  [MessageType.HYDROGEN_BOMB_INBOUND, "nuke"],
  [MessageType.MIRV_INBOUND, "mirv"],
]);

/** The notices of the coordinated attacks (en.json, events_display). */
const NOTICES: Readonly<Record<string, DangerKind>> = {
  "events_display.naval_invasion_inbound": "landing",
  "events_display.landing_incoming": "landing",
  "events_display.salvo_incoming": "strike",
  "events_display.bombers_incoming": "strike",
  "events_display.assault_incoming": "airborne",
  "events_display.airlift_incoming": "airborne",
  "events_display.port_blockaded": "fleet",
  "events_display.enemy_carrier_near": "fleet",
  "events_display.mercenaries_on_you": "attack",
  "events_display.guerrilla_on_you": "attack",
  "events_display.bridge_toward_you": "attack",
};

/** Announced once and for all: they neither hush an army's attack, drawn the
 *  same, nor are hushed by one. */
const ON_THEIR_OWN: ReadonlySet<string> = new Set([
  "events_display.guerrilla_on_you",
  "events_display.bridge_toward_you",
]);

/** An attack back within this time was asked for: no alarm. */
const RETALIATION_TICKS = 150;
/** The same danger doesn't light up again before this. */
const QUIET_TICKS: Readonly<Record<DangerKind, number>> = {
  attack: 150,
  landing: 120,
  strike: 80,
  airborne: 80,
  nuke: 60,
  mirv: 80,
  fleet: 300,
  betrayal: 0,
};
/** Share of our army under which an attack is not worth an alarm. */
const SERIOUS = 1 / 5;

export class DangerWatch {
  private readonly seen = new Set<string>();
  /** smallID -> tick of our last attack on them. */
  private readonly struck = new Map<number, number>();
  private readonly last = new Map<string, number>();

  /** Once a tick: what has just begun, the gravest first. */
  tick(game: GameView): Threat[] {
    const me = game.myPlayer();
    if (me === null || !me.isAlive()) {
      this.seen.clear();
      this.struck.clear();
      this.last.clear();
      return [];
    }
    this.noteOwnAttacks(game, me);
    const threats = [
      ...this.announced(game, me),
      ...this.betrayed(game, me),
      ...this.attacked(game, me),
    ];
    const now = game.ticks();
    return threats.filter(({ kind, said }) => {
      const what = said !== undefined && ON_THEIR_OWN.has(said) ? said : kind;
      const before = this.last.get(what);
      if (before !== undefined && now - before < QUIET_TICKS[kind])
        return false;
      this.last.set(what, now);
      return true;
    });
  }

  private announced(game: GameView, me: PlayerView): Threat[] {
    const updates = game.updatesSinceLastTick();
    if (updates === null) return [];
    const out: Threat[] = [];
    for (const u of updates[GameUpdateType.UnitIncoming] ?? []) {
      if (u.playerID !== me.smallID()) continue;
      const kind = NUKES.get(u.messageType) ?? NOTICES[u.message];
      if (kind === undefined) continue;
      const unit = game.unit(u.unitID);
      out.push({
        kind,
        by: unit?.owner() ?? null,
        place: unit?.targetTile() ?? null,
        from: unit?.tile() ?? null,
        said: u.message,
      });
    }
    for (const u of updates[GameUpdateType.DisplayEvent] ?? []) {
      if (u.playerID !== me.smallID()) continue;
      const kind = NOTICES[u.message];
      if (kind === undefined) continue;
      const unit = u.unitID === undefined ? undefined : game.unit(u.unitID);
      const by =
        u.focusPlayerID === undefined
          ? unit?.owner()
          : game.playerBySmallID(u.focusPlayerID);
      out.push({
        kind,
        by: by?.isPlayer() ? (by as PlayerView) : null,
        place: u.focusTile ?? null,
        from: unit?.tile() ?? null,
        said: u.message,
      });
    }
    const grave: readonly DangerKind[] = ["mirv", "nuke"];
    const rank = (t: Threat) => {
      const i = grave.indexOf(t.kind);
      return i < 0 ? grave.length : i;
    };
    return out.sort((a, b) => rank(a) - rank(b));
  }

  private betrayed(game: GameView, me: PlayerView): Threat[] {
    const broken = game.updatesSinceLastTick()?.[GameUpdateType.BrokeAlliance];
    return (broken ?? [])
      .filter((u) => game.playerBySmallID(u.betrayedID) === me)
      .map((u) => {
        const by = game.playerBySmallID(u.traitorID);
        return {
          kind: "betrayal" as const,
          by: by.isPlayer() ? (by as PlayerView) : null,
          place: null,
          from: heart(game, by as PlayerView),
        };
      });
  }

  private noteOwnAttacks(game: GameView, me: PlayerView): void {
    const now = game.ticks();
    for (const a of me.outgoingAttacks()) {
      if (a.targetID !== 0 && !a.retreating && !this.struck.has(a.targetID)) {
        this.struck.set(a.targetID, now);
      }
    }
    for (const [id, tick] of this.struck) {
      if (now - tick > RETALIATION_TICKS) this.struck.delete(id);
    }
  }

  private attacked(game: GameView, me: PlayerView): Threat[] {
    const attacks = me.incomingAttacks();
    const out: Threat[] = [];
    for (const a of attacks) {
      if (a.retreating || this.seen.has(a.id)) continue;
      const by = game.playerBySmallID(a.attackerID) as PlayerView;
      const answered = this.struck.has(a.attackerID);
      // A small one is looked at again: more may join it.
      const serious = a.troops >= me.troops() * SERIOUS;
      if (by.type() !== PlayerType.Bot && !answered && !serious) continue;
      this.seen.add(a.id);
      if (by.type() === PlayerType.Bot || answered) continue;
      out.push({
        kind: "attack",
        by,
        place: null,
        from: heart(game, by),
      });
    }
    const alive = new Set(attacks.map((a) => a.id));
    for (const id of this.seen) if (!alive.has(id)) this.seen.delete(id);
    return out;
  }
}

/** Where a country's name stands: the middle of its land. */
function heart(game: GameView, player: PlayerView): TileRef | null {
  if (!player.isPlayer?.()) return null;
  const at = player.nameLocation?.();
  if (!at) return null;
  const x = Math.round(at.x);
  const y = Math.round(at.y);
  return game.isValidCoord(x, y) ? game.ref(x, y) : null;
}
