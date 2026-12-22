import { Structures } from "@sovnation/engine-api/game/GameTypes";
import type { EventBus } from "@sovnation/shared/EventBus";
import type { Controller } from "../Controller";
import type { MapRenderer } from "../render/gl/MapRenderer";
import type { MemorialVisual } from "../render/types";
import type { BattleMoment } from "../story/Chronicle";
import type { Chronicler } from "../story/Chronicler";
import { battleLines, type StoryLang } from "../story/Places";
import { chroniclerOf } from "../story/Recorder";
import { BattleNamedEvent, BattleRememberedEvent } from "../story/StoryEvents";
import type { TransformHandler } from "../TransformHandler";
import { getCurrentLanguage } from "../Translate";
import { prefersReducedMotion } from "../utilities/ReducedMotion";
import type { GameView } from "../view/GameView";

/** The player's own battles in champagne, as on the menus; those of others
 *  smaller, white, and not for long. */
const MINE = { px: 26, color: [0.98, 0.84, 0.52], seconds: 5 } as const;
const THEIRS = { px: 19, color: [1, 1, 1], seconds: 3 } as const;

/** Where the name may stand over (below 0) or under its battle, CSS px. */
const LIFTS = [-52, 60, -104, 110, -160, 168];
/** Half its size, against the height of its letters. */
const LETTER = 0.34;
const HALF_HEIGHT = 1.05;
/** Tiles: a stone keeps off the buildings, and may go this far for it. */
const CLEAR = 4;
const AWAY = 14;
/** …or to the coast, for a battle at sea. */
const AWAY_AT_SEA = 45;

export function storyLang(): StoryLang {
  return getCurrentLanguage().startsWith("fr") ? "fr" : "en";
}

/** How the map writes it: capitals, and no letter its font doesn't have. */
export function onTheMap(text: string): string {
  return text.toLocaleUpperCase().replace(/’/g, "'").replace(/–/g, "-");
}

/**
 * The named battles on the map: the name over the place for a few seconds
 * when a battle becomes a great one, and a small stone once it is over. The
 * chronicle decides which they are; there is never more than one name at a
 * time, and nothing stays but the stone.
 */
export class BattleNameController implements Controller {
  private chronicler: Chronicler | undefined;
  /** Where each stone stands, once found. */
  private readonly spots = new Map<BattleMoment, MemorialVisual | null>();
  private resumed = false;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly transform: TransformHandler,
    private readonly view: Pick<MapRenderer, "showTitle" | "setMemorials">,
  ) {}

  init(): void {
    this.chronicler = chroniclerOf(this.game);
    this.eventBus.on(BattleNamedEvent, this.onNamed);
    this.eventBus.on(BattleRememberedEvent, this.onRemembered);
  }

  dispose(): void {
    this.eventBus.off(BattleNamedEvent, this.onNamed);
    this.eventBus.off(BattleRememberedEvent, this.onRemembered);
  }

  /** The stones of a save, once its land is there. */
  tick(): void {
    if (this.resumed || this.game.inSpawnPhase()) return;
    this.resumed = true;
    this.setStones(false);
  }

  private onNamed = ({ battle, place, nth, mine }: BattleNamedEvent): void => {
    const [small, great] = battleLines(place, nth, storyLang());
    const title = onTheMap(great);
    const look = mine ? MINE : THEIRS;
    this.view.showTitle({
      x: battle.x,
      y: battle.y,
      lift: this.liftOf(battle.x, battle.y, title.length, look.px),
      small: onTheMap(small),
      great: title,
      ...look,
      calm: prefersReducedMotion(),
    });
  };

  private onRemembered = (): void => this.setStones(true);

  private setStones(fresh: boolean): void {
    if (this.chronicler === undefined) return;
    const stones: MemorialVisual[] = [];
    for (const battle of this.chronicler.stones()) {
      let spot = this.spots.get(battle);
      if (spot === undefined) {
        const at = this.spotFor(battle);
        spot = at === null ? null : { ...at, fresh };
        this.spots.set(battle, spot);
      }
      if (spot !== null) stones.push(spot);
    }
    if (stones.length > 0) this.view.setMemorials(stones);
  }

  /** The nearest land with no building on it. */
  private spotFor({ x: bx, y: by, sea }: BattleMoment) {
    const { game } = this;
    const most = sea ? AWAY_AT_SEA : AWAY;
    const [cx, cy] = [Math.round(bx), Math.round(by)];
    for (let r = 0; r <= most; r++) {
      for (let dy = -r; dy <= r; dy++) {
        const step = Math.abs(dy) === r ? 1 : 2 * r;
        for (let dx = -r; dx <= r; dx += Math.max(1, step)) {
          const [x, y] = [cx + dx, cy + dy];
          if (!game.isValidCoord(x, y)) continue;
          const tile = game.ref(x, y);
          if (!game.isLand(tile) || game.isShore(tile)) continue;
          if (game.nearbyUnits(tile, CLEAR, Structures.types).length > 0) {
            continue;
          }
          return { x, y };
        }
      }
    }
    return null;
  }

  /** The first place that hides no country's name, or the emptiest. */
  private liftOf(x: number, y: number, letters: number, px: number): number {
    const { transform, game } = this;
    if (transform.onGlobe()) return LIFTS[0];
    const scale = transform.scale;
    const half = letters * px * LETTER;
    const high = px * HALF_HEIGHT;
    let best = LIFTS[0];
    let least = Infinity;
    for (const lift of LIFTS) {
      let hidden = 0;
      for (const p of game.playerViews()) {
        const name = p.isAlive() ? p.nameLocation() : undefined;
        if (name === undefined || name.size < 1) continue;
        const em = emOf(name.size) * scale;
        const wide = em * (0.3 * p.displayName().length + 1.6);
        const dx = Math.abs(name.x - x) * scale;
        // A plate is its name, and its troops under it.
        const dy = Math.abs(name.y * scale + em * 0.35 - (y * scale + lift));
        const over = Math.min(half + wide - dx, 2 * half);
        const up = Math.min(high + em - dy, 2 * high);
        if (over > 0 && up > 0) hidden += over * up;
      }
      if (hidden < least) {
        least = hidden;
        best = lift;
      }
      if (hidden === 0) break;
    }
    return best;
  }
}

/** Height of a country's name, tiles (name-pass nameWorldScale). */
function emOf(size: number): number {
  const b = Math.max(1, Math.floor(size));
  return Math.max(4, Math.floor(b * 0.32)) * Math.min(b * 0.25, 3);
}
