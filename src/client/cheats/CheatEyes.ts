/**
 * "See everything", for the solo test panel: enemy submarines under water,
 * how far every weapon reaches, when each one can fire again, and what every
 * country really has. Drawing only: the game knows nothing of it.
 */

import {
  Cell,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import type { Zone, ZoneCircle } from "../render/gl/passes/ZonePass";
import { translateText } from "../Utils";
import type { CheatDesk } from "./CheatDesk";
import { reloadSeconds, unitReach } from "./UnitReach";

export const EYES = ["submarines", "ranges", "reloads", "numbers"] as const;
export type Eye = (typeof EYES)[number];

/**
 * Each weapon's own colour, the same whoever owns it. A coastal battery
 * shells a strip along its coast, no circle: the buoys show it.
 */
const RANGE_COLORS: readonly [UnitType, readonly [number, number, number]][] = [
  [UnitType.SAMLauncher, [0.2, 0.55, 1]],
  [UnitType.DefensePost, [0.75, 0.75, 0.78]],
  [UnitType.Warship, [0.2, 0.8, 0.75]],
  [UnitType.Submarine, [0.95, 0.3, 0.3]],
  [UnitType.Bomber, [0.75, 0.45, 1]],
];
const ARMED: readonly UnitType[] = [
  UnitType.SAMLauncher,
  UnitType.MissileSilo,
  UnitType.Submarine,
  UnitType.Bomber,
];
/** Most labels at once: beyond that nobody reads them. */
const MOST_LABELS = 90;
/** Room a unit's label takes, in screen pixels. */
const LABEL = { width: 44, height: 17 };
/** Only every so many ticks: nothing here is urgent. */
const LOOK_EVERY = 3;
/** Under this scale (pixels a tile) the unit labels are noise. */
const LABEL_SCALE = 0.9;
/** A country smaller than this (tiles) gets no line of numbers. */
const SMALL = 400;

interface Label {
  el: HTMLElement;
  text: string;
  x: number;
  y: number;
  /** Screen pixels under that point. */
  under: number;
}

export class CheatEyes {
  private readonly on = new Set<Eye>();
  private layer: HTMLElement | null = null;
  private readonly labels = new Map<string, Label>();
  private frame: number | null = null;
  private readonly offTick: () => void;
  private looks = 0;
  private hadZones = false;

  constructor(private readonly desk: CheatDesk) {
    this.offTick = desk.onTick(() => {
      if (this.on.size > 0 && ++this.looks % LOOK_EVERY === 0) this.look();
    });
  }

  dispose(): void {
    this.offTick();
    this.set([]);
  }

  has(eye: Eye): boolean {
    return this.on.has(eye);
  }

  list(): Eye[] {
    return [...this.on];
  }

  toggle(eye: Eye): void {
    const next = new Set(this.on);
    if (!next.delete(eye)) next.add(eye);
    this.set([...next]);
  }

  set(eyes: readonly Eye[]): void {
    this.on.clear();
    for (const eye of eyes) this.on.add(eye);
    this.desk.place.view.setSeeAll(this.on.has("submarines"));
    this.look();
    this.desk.changed();
  }

  private look(): void {
    this.ranges();
    this.tag();
  }

  // ---------------------------------------------------------------- ranges

  private ranges(): void {
    if (!this.on.has("ranges")) {
      if (this.hadZones) this.desk.place.view.setZones("eyes", []);
      this.hadZones = false;
      return;
    }
    const { game } = this.desk;
    const box = this.box();
    const zones: Zone[] = [];
    for (const [type, color] of RANGE_COLORS) {
      const circles: ZoneCircle[] = [];
      for (const unit of game.units(type)) {
        if (!unit.isActive() || unit.isUnderConstruction()) continue;
        if (!this.desk.sees(unit)) continue;
        const r = unitReach(game, type, unit.level());
        const tile = unit.tile();
        const [x, y] = [game.x(tile), game.y(tile)];
        if (x + r < box.left || x - r > box.right) continue;
        if (y + r < box.top || y - r > box.bottom) continue;
        circles.push({ x, y, r });
      }
      if (circles.length === 0) continue;
      // Neighbours together: each lot is drawn over what it spans.
      circles.sort((a, b) => a.x - b.x || a.y - b.y);
      zones.push({ circles, color, fill: 0.035, line: 0.75 });
    }
    this.hadZones = true;
    this.desk.place.view.setZones("eyes", zones);
  }

  private box(): { left: number; top: number; right: number; bottom: number } {
    const [from, to] = this.desk.place.camera.screenBoundingRect();
    return { left: from.x, top: from.y, right: to.x, bottom: to.y };
  }

  // ---------------------------------------------------------------- labels

  private tag(): void {
    const seen = new Set<string>();
    if (this.on.has("numbers")) this.tagCountries(seen);
    if (this.on.has("reloads") && this.desk.place.camera.scale >= LABEL_SCALE) {
      this.tagWeapons(seen);
    }
    for (const [key, label] of this.labels) {
      if (seen.has(key)) continue;
      label.el.remove();
      this.labels.delete(key);
    }
    if (this.labels.size > 0) {
      this.frame ??= requestAnimationFrame(this.follow);
    } else {
      this.layer?.remove();
      this.layer = null;
    }
  }

  private tagCountries(seen: Set<string>): void {
    const { game } = this.desk;
    const box = this.box();
    const config = game.config();
    for (const p of this.desk.countries()) {
      if (seen.size >= MOST_LABELS) return;
      if (p.type() === PlayerType.Bot || p.numTilesOwned() < SMALL) continue;
      const at = p.nameLocation();
      if (at === undefined || !inside(at.x, at.y, box)) continue;
      const text = translateText("cheat_panel.eyes.numbers_line", {
        gold: renderNumber(p.gold()),
        troops: renderTroops(p.troops()),
        most: renderTroops(config.maxTroops(p)),
      });
      this.put(seen, `p${p.smallID()}`, "country", text, at.x, at.y, 20);
    }
  }

  private tagWeapons(seen: Set<string>): void {
    const { game, place } = this.desk;
    const box = this.box();
    /** Where labels stand already, in screen pixels: no two on one spot. */
    const taken: { x: number; y: number }[] = [];
    const free = (x: number, y: number, below: number): number => {
      const at = place.camera.worldToScreenCoordinates(new Cell(x, y));
      const spot = { x: at.x, y: at.y + below };
      for (let i = 0; i < taken.length; i++) {
        const t = taken[i];
        if (Math.abs(t.x - spot.x) >= LABEL.width) continue;
        if (Math.abs(t.y - spot.y) >= LABEL.height) continue;
        spot.y = t.y + LABEL.height;
        i = -1;
      }
      taken.push(spot);
      return spot.y - at.y;
    };
    for (const type of ARMED) {
      for (const unit of game.units(type)) {
        if (seen.size >= MOST_LABELS) return;
        if (!unit.isActive() || unit.isUnderConstruction()) continue;
        if (!this.desk.sees(unit) && type !== UnitType.Bomber) continue;
        const tile = unit.tile();
        const [x, y] = [game.x(tile), game.y(tile)];
        if (!inside(x, y, box)) continue;
        const wait = reloadSeconds(game, unit);
        if (wait === null) continue;
        const text =
          wait === 0
            ? translateText("cheat_panel.eyes.ready")
            : translateText("cheat_panel.eyes.wait", { seconds: wait });
        const kind = wait === 0 ? "ready" : "wait";
        this.put(seen, `u${unit.id()}`, kind, text, x, y, free(x, y, 14));
      }
    }
  }

  private put(
    seen: Set<string>,
    key: string,
    kind: string,
    text: string,
    x: number,
    y: number,
    below: number,
  ): void {
    seen.add(key);
    let label = this.labels.get(key);
    if (label === undefined) {
      if (this.layer === null) {
        this.layer = document.createElement("div");
        this.layer.className = "sov-cheat-labels";
        // Under the interface, over the map.
        document.body.prepend(this.layer);
      }
      const el = document.createElement("span");
      this.layer.append(el);
      this.labels.set(key, (label = { el, text: "", x, y, under: below }));
    }
    if (label.text !== text) label.el.textContent = label.text = text;
    if (label.el.dataset.kind !== kind) label.el.dataset.kind = kind;
    label.x = x + 0.5;
    label.y = y + 0.5;
    label.under = below;
  }

  private follow = (): void => {
    this.frame = null;
    if (this.labels.size === 0) return;
    const { camera } = this.desk.place;
    const flat = !camera.onGlobe();
    this.layer?.classList.toggle("is-away", !flat);
    if (flat) {
      for (const { el, x, y, under } of this.labels.values()) {
        const p = camera.worldToScreenCoordinates(new Cell(x, y));
        const down = p.y + under;
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(down)}px) translateX(-50%)`;
      }
    }
    this.frame = requestAnimationFrame(this.follow);
  };
}

function inside(
  x: number,
  y: number,
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
}
