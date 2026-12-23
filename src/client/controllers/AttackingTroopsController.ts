/**
 * AttackingTroopsController — one figure beside each front of mine: how many
 * soldiers are there, and how many are still on their way ("1,2M at the
 * front", "3,2M on the way"), as the engine counts them. White: they advance;
 * grey: they hold; red: they fall back. A country that attacks me shows me
 * the same.
 */
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyColumn,
  ColumnState,
  GameUpdateType,
} from "@sovnation/engine-api/game/GameUpdates";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import { AlternateViewEvent } from "../InputHandler";
import { MapRenderer } from "../render/gl";
import type { AttackTroopLabel } from "../render/gl/passes/WorldTextPass";
import { UserSettings } from "../UserSettings";
import { renderDecimal, translateText } from "../Utils";
import { GameView, PlayerView } from "../view";

const COLORS: Readonly<Record<ColumnState, readonly [number, number, number]>> =
  {
    [ColumnState.Advances]: [1, 1, 1],
    [ColumnState.Holds]: [0.72, 0.72, 0.72],
    [ColumnState.FallsBack]: [0.95, 0.52, 0.48],
  };
/** What they do is only said once it has lasted that long (ticks). */
const LASTS = 20;
/** Those on the way are not told below that share of the column. */
const FEW = 0.02;
/** The figure slides to where the front is now (ms), or jumps this far. */
const SLIDE_MS = 400;
const JUMP_TILES = 200;

/** A figure of the map; its label is what the renderer draws. */
interface Figure {
  readonly label: AttackTroopLabel;
  /** What it says they do, what they do now, and since when. */
  said: ColumnState;
  now: ColumnState;
  since: number;
  /** It slides from there to there. */
  from: [x: number, y: number];
  to: [x: number, y: number];
  at: number;
}

export class AttackingTroopsController implements Controller {
  private figures = new Map<number, Figure>();
  private alternateView = false;
  private shown = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly userSettings: UserSettings,
    private readonly view: MapRenderer,
  ) {}

  init() {
    this.eventBus.on(AlternateViewEvent, (e) => {
      this.alternateView = e.alternateView;
    });
    const drive = () => {
      this.draw(performance.now());
      requestAnimationFrame(drive);
    };
    requestAnimationFrame(drive);
  }

  tick() {
    const steps = this.game.updatesSinceLastTick()?.[GameUpdateType.ArmyField];
    for (const step of steps ?? []) this.read(step.columns);
  }

  private read(columns: readonly ArmyColumn[]): void {
    const before = this.figures;
    this.figures = new Map();
    const me = this.game.myPlayer()?.smallID();
    if (me === undefined) return;
    const now = performance.now();
    const tick = this.game.ticks();
    for (const c of columns) {
      if (!this.concerns(c, me)) continue;
      const x = this.game.x(c.at);
      const y = this.game.y(c.at);
      const f = before.get(c.id) ?? {
        label: {
          ...{ x, y, text: "", small: "" },
          ...{ colorR: 1, colorG: 1, colorB: 1 },
        },
        ...{ said: c.state, now: c.state, since: tick },
        ...{ from: [x, y], to: [x, y], at: now },
      };
      this.figures.set(c.id, f);
      if (f.to[0] !== x || f.to[1] !== y) {
        const far = Math.hypot(x - f.label.x, y - f.label.y) > JUMP_TILES;
        f.from = far ? [x, y] : [f.label.x, f.label.y];
        f.to = [x, y];
        f.at = now;
      }
      if (c.state !== f.now) {
        f.now = c.state;
        f.since = tick;
      }
      if (tick - f.since >= LASTS) f.said = f.now;
      const { label } = f;
      [label.colorR, label.colorG, label.colorB] = COLORS[f.said];
      const lines = [];
      if (c.front >= 1) lines.push(said("front", c.front));
      if (c.coming > FEW * (c.front + c.coming)) {
        lines.push(said("coming", c.coming));
      }
      [label.text = "", label.small = ""] = lines;
    }
  }

  /** Between countries, and I am one of them. Tribes only defend. */
  private concerns(c: ArmyColumn, me: number): boolean {
    if (c.target === 0) return false;
    if (c.owner === me) return true;
    if (c.target !== me) return false;
    const by = this.game.playerBySmallID(c.owner);
    return by.isPlayer() && (by as PlayerView).type() !== PlayerType.Bot;
  }

  private draw(now: number): void {
    const hidden =
      this.alternateView || !this.userSettings.attackingTroopsOverlay();
    const labels: AttackTroopLabel[] = [];
    if (!hidden) {
      for (const { label, from, to, at } of this.figures.values()) {
        const t = Math.min(1, (now - at) / SLIDE_MS);
        const k = t * t * (3 - 2 * t);
        label.x = from[0] + (to[0] - from[0]) * k;
        label.y = from[1] + (to[1] - from[1]) * k;
        labels.push(label);
      }
    }
    if (labels.length === 0 && !this.shown) return;
    this.shown = labels.length > 0;
    this.view.setAttackTroopLabels(labels);
  }
}

function said(what: "front" | "coming", troops: number): string {
  return translateText(`front_figure.${what}`, { troops: roughly(troops) });
}

/** "4,4M", "510K", "28K": two figures are enough to compare armies. */
export function roughly(troops: number): string {
  let n = Math.round(troops / 10);
  if (n >= 100) {
    const step = 10 ** (Math.floor(Math.log10(n)) - 1);
    n = Math.round(n / step) * step;
  }
  for (const [unit, name] of UNITS) {
    if (n < unit) continue;
    return renderDecimal(n / unit, n < 10 * unit ? 1 : 0) + name;
  }
  return String(n);
}

const UNITS = [
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
] as const;
