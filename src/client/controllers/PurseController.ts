import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import { renderNumber } from "@sovnation/engine-lib/Format";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { BUILD_CATEGORIES } from "../hud/BuildCategories";
import { playUiFx } from "../sovnation/fx/UiFx";
import {
  BuildUnitIntentEvent,
  SendUpgradeStructureIntentEvent,
} from "../Transport";
import type { GameView } from "../view";

/** Sums this close together are shown as one, and shown at most this often. */
const GAINS_MS = 1600;
/** A sum smaller than this part of what one holds is not worth a word. */
const WORTH_SAYING = 0.03;
/** The gold leaves a few ticks after the order; later, it paid something else. */
const PAID_MS = 3000;

/** What was bought, as it stands in the build bar: its line, or its drawer. */
function inTheBar(type: UnitType): HTMLElement | null {
  for (const category of BUILD_CATEGORIES) {
    const item = category.items.find((it) => it.type === type);
    if (item === undefined) continue;
    for (const place of [
      `[data-unit="${item.key}"]`,
      `[data-category="${category.key}"]`,
    ]) {
      const el = document.querySelector<HTMLElement>(`unit-display ${place}`);
      if (el !== null && el.offsetWidth > 0) return el;
    }
  }
  return null;
}

/**
 * The player's purse: a sum that comes in rises into the gold counter, a sum
 * that is spent falls out of it, and what it paid for is marked in the build
 * bar. The regular income says nothing: the counter shows it.
 */
export class PurseController implements Controller {
  private gold: number | null = null;
  private earned = 0;
  private coming = 0;
  private saidAt = -Infinity;
  private ordered: { type: UnitType; at: number } | null = null;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
  ) {}

  init() {
    const order = (type: UnitType) => {
      this.ordered = { type, at: performance.now() };
    };
    const built = (e: BuildUnitIntentEvent) => order(e.unit);
    const raised = (e: SendUpgradeStructureIntentEvent) => order(e.unitType);
    this.eventBus.on(BuildUnitIntentEvent, built);
    this.eventBus.on(SendUpgradeStructureIntentEvent, raised);
    return () => {
      this.eventBus.off(BuildUnitIntentEvent, built);
      this.eventBus.off(SendUpgradeStructureIntentEvent, raised);
    };
  }

  tick() {
    const me = this.game.myPlayer();
    if (me === null || !me.isAlive() || this.game.inSpawnPhase()) {
      this.gold = null;
      this.coming = 0;
      return;
    }
    const held = this.gold;
    const gold = Number(me.gold());
    const earned = me.goldEarned();
    // The income of the same tick hides a little of what went out.
    const out = (held ?? 0) + Math.max(0, earned - this.earned) - gold;
    this.gold = gold;
    this.earned = earned;
    if (held === null) return;

    const now = performance.now();
    if (gold < held) this.paid(out, held, now);
    this.coming += this.received(me.id());
    if (this.coming === 0 || now - this.saidAt < GAINS_MS) return;
    const sum = this.coming;
    this.coming = 0;
    if (sum < gold * WORTH_SAYING) return;
    if (this.say("gain", `+${renderNumber(sum)}`)) this.saidAt = now;
  }

  /** What this tick brought on top of the regular income. */
  private received(me: string): number {
    const updates = this.game.updatesSinceLastTick();
    if (!updates) return 0;
    let sum = 0;
    for (const e of updates[GameUpdateType.BonusEvent] ?? []) {
      if (e.player === me && e.gold > 0) sum += e.gold;
    }
    for (const e of updates[GameUpdateType.ConquestEvent] ?? []) {
      if (e.conquerorId === me) sum += Number(e.gold);
    }
    for (const e of updates[GameUpdateType.DonateEvent] ?? []) {
      if (e.recipientId === me && e.donationType === "gold") {
        sum += Number(e.amount);
      }
    }
    return sum;
  }

  private paid(sum: number, held: number, now: number) {
    const ordered = this.ordered;
    if (ordered !== null && now - ordered.at < PAID_MS) {
      this.ordered = null;
      const line = inTheBar(ordered.type);
      // A line in hand is dark in every direction, a drawer isn't.
      playUiFx("bought", line, { dark: line?.dataset.unit !== undefined });
    } else if (sum < held * WORTH_SAYING) {
      return;
    }
    this.say("spend", `−${renderNumber(sum)}`);
  }

  private say(kind: "gain" | "spend", text: string): boolean {
    const counter = document.querySelector("sov-top-stats .sov-nation-gold");
    return playUiFx(kind, counter, { text });
  }
}
