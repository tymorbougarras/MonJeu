import type { TileRef } from "@sovnation/engine-api/game/GameMap";
/**
 * AttackingTroopsController — one figure beside each front of mine: how many
 * soldiers are there, and how many are still on their way ("1,2M at the
 * front", "3,2M on the way"), as the engine counts them. White: they advance;
 * grey: they hold; red: they fall back. A country that attacks me shows me
 * the same. A boat of mine about to leave has one too: who is on the coast
 * already, and who still walks there.
 */
import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import {
  type ArmyBoat,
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
/** It keeps its place on the front, which it follows that far at each step,
 *  until the front's middle is this far from there (tiles). */
const FOLLOWS = 8;
const STRAYS = 45;
/** Whose land it is, looked at that far around the front (tiles), says on
 *  which side of it the column stands. */
const AROUND = 12;
const EVERY = 4;

/** Where a figure is: a tile, and the side of the front it stands on. */
type Place = readonly [x: number, y: number, sideX: number, sideY: number];

/** What a figure tells of: the soldiers sent to one front, or to one boat. */
interface Sent {
  readonly key: string;
  readonly where: "front" | "coast";
  readonly owner: number;
  /** Whom they attack; 0: nobody, or the sea. */
  readonly target: number;
  readonly there: number;
  readonly coming: number;
  readonly state: ColumnState;
  readonly at: TileRef;
}

/** A figure of the map; its label is what the renderer draws. */
interface Figure {
  readonly label: AttackTroopLabel;
  /** What it says they do, what they do now, and since when. */
  said: ColumnState;
  now: ColumnState;
  since: number;
  /** The tile of `to`; it slides from there to there. */
  tile: TileRef;
  from: Place;
  to: Place;
  at: number;
}

export class AttackingTroopsController implements Controller {
  private figures = new Map<string, Figure>();
  private alternateView = false;
  /** The figures of the map as last drawn. */
  shown: readonly AttackTroopLabel[] = [];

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
    for (const { columns, boats } of steps ?? []) {
      this.read([...columns.map(ofColumn), ...boats.map(ofBoat)]);
    }
  }

  private read(sent: readonly Sent[]): void {
    const before = this.figures;
    this.figures = new Map();
    const me = this.game.myPlayer()?.smallID();
    if (me === undefined) return;
    const now = performance.now();
    const tick = this.game.ticks();
    for (const c of sent) {
      if (!this.concerns(c, me)) continue;
      const f = before.get(c.key) ?? this.figureOf(c, tick);
      this.figures.set(c.key, f);
      const tile = this.stays(f, c);
      if (f.tile !== tile) {
        const { label } = f;
        const to = this.placeOf(c, tile);
        const far = Math.hypot(to[0] - label.x, to[1] - label.y) > JUMP_TILES;
        f.from = far ? to : [label.x, label.y, label.sideX, label.sideY];
        f.to = to;
        f.tile = tile;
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
      if (c.there >= 1) lines.push(said(c.where, c.there));
      if (c.coming > FEW * (c.there + c.coming)) {
        lines.push(said("coming", c.coming));
      }
      [label.text = "", label.small = ""] = lines;
    }
  }

  private figureOf(c: Sent, tick: number): Figure {
    const at = this.placeOf(c, c.at);
    const [x, y, sideX, sideY] = at;
    const color = { colorR: 1, colorG: 1, colorB: 1 };
    return {
      label: { x, y, sideX, sideY, text: "", small: "", ...color },
      ...{ said: c.state, now: c.state, since: tick },
      ...{ tile: c.at, from: at, to: at, at: 0 },
    };
  }

  /**
   * Where its figure goes: along with the front, right where it stands. The
   * front's middle may leap from one side of a pocket to the other, and a
   * figure that leaps can't be read.
   */
  private stays(f: Figure, c: Sent): TileRef {
    const { game } = this;
    if (f.tile === c.at || c.where === "coast") return c.at;
    const x = game.x(f.tile);
    const y = game.y(f.tile);
    if (Math.hypot(game.x(c.at) - x, game.y(c.at) - y) > STRAYS) return c.at;
    const [, , sideX, sideY] = f.to;
    /** Whose land it is, `n` tiles from there on its own side. */
    const at = (n: number): TileRef => {
      const tx = Math.round(x + sideX * n);
      const ty = Math.round(y + sideY * n);
      return game.isValidCoord(tx, ty) ? game.ref(tx, ty) : -1;
    };
    const front = (n: number) => {
      const [mine, theirs] = [at(n), at(n - 1)];
      if (mine < 0 || theirs < 0) return false;
      return (
        game.ownerID(mine) === c.owner && game.ownerID(theirs) === c.target
      );
    };
    for (let n = 0; n <= FOLLOWS; n++) {
      if (front(-n)) return at(-n);
      if (front(n)) return at(n);
    }
    return c.at;
  }

  /** The figure at `at`, a tile of its front, and the side its land is on. */
  private placeOf(c: Sent, at: TileRef): Place {
    const x = this.game.x(at);
    const y = this.game.y(at);
    let sx = 0;
    let sy = 0;
    for (let dy = -AROUND; dy <= AROUND; dy += EVERY) {
      for (let dx = -AROUND; dx <= AROUND; dx += EVERY) {
        if (!this.game.isValidCoord(x + dx, y + dy)) continue;
        const owner = this.game.ownerID(this.game.ref(x + dx, y + dy));
        const sign = owner === c.owner ? 1 : owner === c.target ? -1 : 0;
        sx += sign * dx;
        sy += sign * dy;
      }
    }
    const far = Math.hypot(sx, sy);
    return far === 0 ? [x, y, 0, 1] : [x, y, sx / far, sy / far];
  }

  /** Between countries, and I am one of them. Tribes only defend. */
  private concerns(c: Sent, me: number): boolean {
    if (c.target === 0 && c.where === "front") return false;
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
        const between = (i: 0 | 1 | 2 | 3) => from[i] + (to[i] - from[i]) * k;
        label.x = between(0);
        label.y = between(1);
        label.sideX = between(2);
        label.sideY = between(3);
        labels.push(label);
      }
    }
    if (labels.length === 0 && this.shown.length === 0) return;
    this.shown = labels;
    this.view.setAttackTroopLabels(labels);
  }
}

function ofColumn(c: ArmyColumn): Sent {
  return { ...c, key: `front ${c.id}`, where: "front", there: c.front };
}

function ofBoat(b: ArmyBoat): Sent {
  const { owner, at, there, coming } = b;
  const key = `boat ${owner} ${at} ${b.to}`;
  const state = ColumnState.Advances;
  return { key, where: "coast", owner, target: 0, there, coming, state, at };
}

function said(what: "front" | "coast" | "coming", troops: number): string {
  return translateText(`front_figure.${what}`, { troops: roughly(troops) });
}

/** "4,4M", "510K", "28K": two figures are enough to compare armies. */
export function roughly(troops: number): string {
  let n = Math.round(troops / 10);
  if (n === 0 && troops > 0) n = 1;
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
