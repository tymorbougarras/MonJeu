/**
 * PlacingMark — SovNation: what surrounds the thing in hand on the map. The
 * building under the pointer is as small as it will be once built, so a mark
 * in the art direction's own hand says where it goes: two arcs of glass, two
 * strokes of chalk, four brackets. It says at once, in red and in words, when
 * the spot won't do, and signs the spot where the click counted: a line that
 * closes, a seal of wax, a lock. The middle of the top and of the bottom stay
 * free: the map writes the price and "Enlarge" there (WorldTextPass).
 *
 * Styles: styles/da/placing.css. Everything moves by transform, and nothing
 * runs while nothing is in hand.
 */

import { Cell } from "@sovnation/engine-api/game/GameTypes";
import { currentDa, type Da } from "../sovnation/Da";
import type { TransformHandler } from "../TransformHandler";

export interface PlacingAim {
  /** The middle of the thing, in tiles. */
  x: number;
  y: number;
  /** Whether a click would place it. */
  ok: boolean;
  /** It has its own cross or circle on the map: words and signs only. */
  bare: boolean;
  /** It holds to a spot near the pointer, and glides from one to the next. */
  held: boolean;
}

export type PlacingSign = "placed" | "refused";

/** Why not, or what else the click would do. */
export interface PlacingWord {
  text: string;
  kind: "bad" | "warn";
}

/** The pointer must stay on ground that won't do before it is told why. */
const REST_MS = 170;
/** A sign is gone after this; its style is done before. */
const SIGN_MS = 720;
/** The mark takes this long to leave (placing.css). */
const LEAVE_MS = 170;
/** How fast a held mark reaches its spot (the time to cover most of it). */
const GLIDE_MS = 45;
/** The words stand this far beside the middle of the mark, and off the edge. */
const BESIDE_PX = 58;
const EDGE_PX = 12;

const ARC_LEFT = "M20.5 33 A34 34 0 0 0 20.5 67";
const ARC_RIGHT = "M79.5 33 A34 34 0 0 1 79.5 67";
/** The same by hand: two strokes that don't quite follow each other. */
const CHALK = [
  "M23 30 C15 40 14 57 22 69",
  "M20 34 C16 43 17 58 24 66",
  "M78 31 C86 42 85 58 77 70",
  "M81 35 C84 45 82 57 75 66",
];
const BRACKETS = [
  "M8 34 V24 H18",
  "M82 24 H92 V34",
  // A little higher than the top ones: the price is written right under.
  "M92 63 V73 H82",
  "M18 73 H8 V63",
];
const CROSS = ["M34 34 L66 66", "M66 34 L34 66"];
const CHALK_CROSS = ["M31 35 C42 43 55 55 69 66", "M68 32 C58 45 45 55 32 68"];

/** A drop of wax that ran a little under the seal. */
const WAX =
  "M50 21 C58 17 67 22 70 29 C78 32 81 41 78 48 C83 57 79 67 72 69 C69 78 58 82 50 78 C42 82 32 78 29 71 C21 67 17 57 22 50 C18 41 22 32 30 29 C34 21 43 17 50 21 Z";

/** Each line twice: a dark one under it, so it reads on snow as at sea. */
function lines(paths: readonly string[], name = ""): string {
  const drawn = (part: string) =>
    paths
      .map((d) => `<path class="${part} ${name}" d="${d}" pathLength="1"/>`)
      .join("");
  return drawn("is-under") + drawn("is-line");
}

function svg(inside: string): string {
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${inside}</svg>`;
}

const MARK: Record<Da, string> = {
  atlas: svg(lines([ARC_LEFT, ARC_RIGHT])),
  dossier: svg(lines(CHALK)),
  crise: svg(lines(BRACKETS)),
};

const PLACED: Record<Da, string> = {
  atlas: svg(
    lines(["M50 16 A34 34 0 0 1 50 84", "M50 84 A34 34 0 0 1 50 16"]) +
      `<circle class="is-ripple" cx="50" cy="50" r="34"/>`,
  ),
  // The icon of the thing is pressed in the wax (sign()).
  dossier: `<i class="sov-seal">${svg(
    `<path class="is-wax" d="${WAX}"/><path class="is-shine" d="M31 40 C34 32 41 27 49 26"/><circle class="is-rim" cx="50" cy="50" r="20"/>`,
  )}</i>`,
  crise: `${svg(lines(BRACKETS))}<i class="sov-scan"></i>`,
};

const REFUSED: Record<Da, string> = {
  atlas: svg(lines(CROSS)),
  dossier: svg(lines(CHALK_CROSS)),
  crise: svg(lines(CROSS)),
};

interface Sign {
  el: HTMLElement;
  x: number;
  y: number;
  until: number;
}

export class PlacingMark {
  private layer: HTMLDivElement | null = null;
  private mark: HTMLElement | null = null;
  private tag: HTMLElement | null = null;
  private tagSize = { w: 0, h: 0 };
  private at: PlacingAim | null = null;
  /** Where the mark is drawn, on its way to `at`. */
  private drawn = { x: 0, y: 0 };
  private word: PlacingWord | null = null;
  private wordSince = 0;
  private signs: Sign[] = [];
  private frame: number | null = null;
  private last = 0;

  constructor(
    private readonly transformHandler: Pick<
      TransformHandler,
      "worldToScreenCoordinates"
    >,
  ) {}

  /** Where the thing in hand is now, or null once it is put down. */
  aim(aim: PlacingAim | null): void {
    if (aim === null) {
      this.at = null;
      this.word = null;
      this.hideTag();
      this.leave();
      return;
    }
    if (this.at === null || !aim.held) {
      this.drawn.x = aim.x;
      this.drawn.y = aim.y;
    }
    this.at = aim;
    if (aim.bare) this.leave();
    else {
      this.mark ??= this.add("sov-spot", MARK[currentDa()], aim);
      this.mark.classList.toggle("is-bad", !aim.ok);
    }
    this.run();
  }

  /** What to say about the spot, or null when there is nothing to add. */
  say(word: PlacingWord | null): void {
    if (word === null) {
      this.word = null;
      this.hideTag();
      return;
    }
    if (this.word?.kind !== word.kind) this.wordSince = performance.now();
    this.word = word;
    this.run();
  }

  /** The answer to a click, there where it was made. */
  sign(kind: PlacingSign, x: number, y: number, icon?: string): void {
    const da = currentDa();
    const el = this.add(
      `sov-sign is-${kind}`,
      (kind === "placed" ? PLACED : REFUSED)[da],
      { x, y },
    );
    const seal = el.querySelector(".sov-seal");
    if (seal !== null && icon !== undefined) {
      const drawing = document.createElement("of-icon");
      drawing.setAttribute("name", icon);
      drawing.setAttribute("size", "20");
      seal.append(drawing);
    }
    this.signs.push({ el, x, y, until: performance.now() + SIGN_MS });
    if (kind === "refused" && this.mark !== null) {
      // Twice in a row, it shakes twice.
      this.mark.classList.remove("is-no");
      void this.mark.offsetWidth;
      this.mark.classList.add("is-no");
    }
    this.run();
  }

  dispose(): void {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.layer?.remove();
    this.tag?.remove();
    this.layer = this.mark = this.tag = null;
    this.at = this.word = null;
    this.signs = [];
  }

  /** One more on the map, in its place from its first frame. */
  private add(
    name: string,
    inside: string,
    at: { x: number; y: number },
  ): HTMLElement {
    if (this.layer === null) {
      this.layer = document.createElement("div");
      this.layer.className = "sov-spots";
      // Under the HUD, over the map.
      document.body.prepend(this.layer);
    }
    const el = document.createElement("div");
    el.className = name;
    // The first box is moved about, the second one plays.
    el.innerHTML = `<div>${inside}</div>`;
    this.move(el, this.screen(at.x, at.y));
    this.layer.append(el);
    return el;
  }

  private leave(): void {
    const mark = this.mark;
    if (mark === null) return;
    this.mark = null;
    mark.classList.add("is-leaving");
    setTimeout(() => mark.remove(), LEAVE_MS);
  }

  private hideTag(): void {
    this.tag?.classList.remove("is-on");
  }

  private run(): void {
    if (this.frame !== null) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.follow);
  }

  /** The mark and the signs follow the camera, frame by frame. */
  private follow = (now: number) => {
    this.frame = null;
    this.signs = this.signs.filter((s) => {
      if (now < s.until) {
        this.move(s.el, this.screen(s.x, s.y));
        return true;
      }
      s.el.remove();
      return false;
    });
    const { at } = this;
    if (at !== null) {
      const step = at.held
        ? 1 - Math.exp(-Math.max(0, now - this.last) / GLIDE_MS)
        : 1;
      this.drawn.x += (at.x - this.drawn.x) * step;
      this.drawn.y += (at.y - this.drawn.y) * step;
      const p = this.screen(this.drawn.x, this.drawn.y);
      if (this.mark !== null) this.move(this.mark, p);
      this.showTag(p, now);
    }
    this.last = now;
    if (at !== null || this.signs.length > 0) {
      this.frame = requestAnimationFrame(this.follow);
    }
  };

  private screen(x: number, y: number): { x: number; y: number } {
    return this.transformHandler.worldToScreenCoordinates(new Cell(x, y));
  }

  private move(el: HTMLElement, p: { x: number; y: number }): void {
    const to = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    if (el.style.transform !== to) el.style.transform = to;
  }

  private showTag(p: { x: number; y: number }, now: number): void {
    if (this.word === null || now - this.wordSince < REST_MS) return;
    if (this.tag === null) {
      this.tag = document.createElement("div");
      this.tag.className = "sov-aim-tag sov-spot-tag";
      document.body.append(this.tag);
    }
    const { tag, word } = this;
    if (tag.dataset.kind !== word.kind || tag.textContent !== word.text) {
      tag.dataset.kind = word.kind;
      const line = document.createElement("b");
      line.textContent = word.text;
      tag.replaceChildren(line);
      this.tagSize = { w: tag.offsetWidth, h: tag.offsetHeight };
    }
    const { w, h } = this.tagSize;
    const right = p.x + BESIDE_PX;
    const fits = right + w <= window.innerWidth - EDGE_PX;
    this.move(tag, {
      x: Math.round(fits ? right : p.x - BESIDE_PX - w),
      y: Math.round(
        Math.min(
          window.innerHeight - EDGE_PX - h,
          Math.max(EDGE_PX, p.y - h / 2),
        ),
      ),
    });
    tag.classList.add("is-on");
  }
}
