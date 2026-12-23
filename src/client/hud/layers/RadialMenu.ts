import { EventBus, GameEvent } from "@sovnation/shared/EventBus";
import { Controller } from "../../Controller";
import {
  CloseViewEvent,
  FORWARDED_CLICK,
  FORWARDED_TOUCH_CLICK,
} from "../../InputHandler";
import { playCue } from "../../sound/CuePlayer";
import type { SoundEffect } from "../../sound/Sounds";
import { uiIconUrl } from "../../sovnation/DaIcons";
import { clickAt, ClickAt, isSecondClick } from "../../utilities/DoubleClick";
import { prefersReducedMotion } from "../../utilities/ReducedMotion";
import { renderPercent, translateText } from "../../Utils";
import { FleetPlannedEvent, type FleetPlan } from "../FleetShares";
import type {
  WheelHead,
  WheelItem,
  WheelModel,
  WheelShare,
} from "./WheelItems";

/**
 * SovNation: the wheel a right click opens. It draws a WheelModel
 * (RadialMenuElements.ts says what is in it): the main order in the middle,
 * the others around it, whose land it is above, and below, what the item
 * under the cursor would do or why it can't. Beside it, what is worth doing
 * now; on its rim, the share of the forces the orders take.
 *
 * Plain HTML, placed here and dressed by styles/da/hud-wheel.css, which holds
 * the look and the whole motion of each art direction. The nodes are kept
 * from one reading of the game to the next, so nothing flickers or replays.
 */

export class CloseRadialMenuEvent implements GameEvent {
  constructor() {}
}

// HUD layers that want a tap to reach them even while the wheel's full-screen
// overlay is open. Such as Control Panel and Unit Display (build bar)
const CLICK_THROUGH_SELECTOR = "[data-radial-click-through]";

/**
 * The wheel's overlay covers the whole viewport, so a tap on a HUD layer
 * below it (the build bar or the attack % slider) would only dismiss the
 * wheel. Forward the tap to the layer underneath so a single tap still
 * selects the build/attack %. The wheel's own parts stop their clicks from
 * bubbling: every click that reaches the overlay is a tap beside them.
 */
export function forwardClickToLayerBelow(
  event: MouseEvent,
  pointerType: string | null = null,
): void {
  const below = document.elementFromPoint(event.clientX, event.clientY);
  if (!below?.closest(CLICK_THROUGH_SELECTOR)) return;
  const forwarded = new MouseEvent("click", {
    bubbles: true,
    cancelable: true,
    clientX: event.clientX,
    clientY: event.clientY,
  });
  // The layer below has to tell this tap apart from a real press: the browser
  // only moves a range input on a press it made itself.
  (forwarded as unknown as Record<string, unknown>)[FORWARDED_CLICK] = true;
  if (pointerType === "touch") {
    (forwarded as unknown as Record<string, unknown>)[FORWARDED_TOUCH_CLICK] =
      true;
  }
  below.dispatchEvent(forwarded);
}

/** Pixels between two items, at least, and between them and the rim. */
const GAP = 6;
const RIM = 18;
/** How far from the middle a few items sit. */
const NEAR_RADIUS = 106;
/** The head above the wheel and the caption below it, with their margins. */
const HEAD_ROOM = 62;
const CAPTION_ROOM = 104;
const SIDE_ROOM = 150;
const EDGE = 8;
/** The list beside the wheel: its width, and how far from the rim it is. */
const NOW_WIDTH = 236;
const NOW_GAP = 56;
/** Its height with every line shown, to look for a free side (px). */
const NOW_HEIGHT = 190;
/** Lines shown at once in that list, and with the rest unfolded. */
const NOW_LINES = 3;
const NOW_MOST = 7;
/** Half the bead, across and down, and its distance from the rim (px). */
const BEAD = { x: 23, y: 11, gap: 7, near: 0.88 };
/** The rim's bead moves by this many percent, a notch of the mouse wheel. */
const SHARE_STEP = 5;
/** Pixels of scrolling worth a notch: a trackpad sends many small ones. */
const NOTCH = 40;
/** How long the wheel takes to leave the screen; clicks go through at once. */
const LEAVE_MS = 200;
const REOPEN_COOLDOWN_MS = 300;
/** It opens under the cursor: what it slides under there isn't aimed at. */
const OPENING_MS = 220;

export interface RingLayout {
  /** Size of an item, and how far from the middle it sits. */
  size: number;
  radius: number;
  /** Degrees, clockwise from the right, one per item. */
  angles: number[];
}

/** Places `count` items evenly, the first on top; two face each other. */
export function ringLayout(count: number): RingLayout {
  const size = count <= 6 ? 78 : count <= 10 ? 70 : 64;
  const first = count === 2 ? 180 : -90;
  const angles = Array.from(
    { length: count },
    (_, i) => first + (360 / count) * i,
  );
  // Items are square in two art directions: two neighbours stay apart when
  // they are, sideways or upwards.
  let apart = Infinity;
  for (let i = 0; count > 2 && i < count; i++) {
    const a = (angles[i] * Math.PI) / 180;
    const b = a + (2 * Math.PI) / count;
    apart = Math.min(
      apart,
      Math.max(
        Math.abs(Math.cos(a) - Math.cos(b)),
        Math.abs(Math.sin(a) - Math.sin(b)),
      ),
    );
  }
  const radius = Math.max(NEAR_RADIUS, Math.ceil((size + GAP) / apart));
  return { size, radius, angles };
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent?: Element,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent?.appendChild(node);
  return node;
}

/** Writes only what changed, so a refresh costs nothing to the layout. */
function setText(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

/** One round of the wheel, the centre included: its nodes and what they show.
 *  A line of the list beside it is one too, with its reason (`why`). */
interface Slot {
  item: WheelItem;
  button: HTMLButtonElement;
  icon: HTMLElement;
  label: HTMLElement;
  note: HTMLElement;
  why?: HTMLElement;
}

export class RadialMenu implements Controller {
  private overlay: HTMLDivElement;
  private wheel: HTMLDivElement;
  private dial: HTMLDivElement;
  private head: HTMLDivElement;
  private caption: HTMLDivElement;
  private centre: Slot;
  private slots: Slot[] = [];
  private now: HTMLDivElement;
  private rows: Slot[] = [];
  private more: HTMLButtonElement;
  private rim: SVGSVGElement;
  private bead: HTMLSpanElement;
  /** Scrolled, not yet worth a notch of the rim (px). */
  private scrolled = 0;

  private model: WheelModel | null = null;
  /** The item whose ring is open, or null on the first one. */
  private ringOf: string | null = null;
  /** The item under the cursor, and the one whose refusal was clicked. */
  private hovered: Slot | null = null;
  private pinned: Slot | null = null;
  private needle = 0;

  private visible = false;
  private anchor = { x: 0, y: 0 };
  private lastHideTime = -Infinity;
  private shownAt = -Infinity;
  private leaving: number | null = null;
  private lastPointerType: string | null = null;
  /** Whether a press has started on the wheel since it opened. */
  private pressedSinceShown = false;
  /** The click that last opened a ring, to tell a double click from a tap. */
  private ringOpenedBy: ClickAt | null = null;

  /** `onShare`: the rim was turned, what the wheel says is out of date. */
  constructor(
    private eventBus: EventBus,
    private onShare: () => void = () => {},
  ) {}

  init() {
    this.build();
    this.eventBus.on(CloseViewEvent, this.onCloseView);
    document.addEventListener("leave-lobby", this.onLeaveLobby);
    window.addEventListener("resize", this.place);
  }

  private onCloseView = () => this.hideRadialMenu();
  private onLeaveLobby = () => this.destroy();

  public destroy(): void {
    document.removeEventListener("leave-lobby", this.onLeaveLobby);
    window.removeEventListener("resize", this.place);
    this.eventBus.off(CloseViewEvent, this.onCloseView);
    if (this.leaving !== null) window.clearTimeout(this.leaving);
    this.visible = false;
    this.overlay?.remove();
  }

  private build() {
    this.overlay = el("div", "radial-menu-container");
    this.overlay.style.display = "none";
    this.ignoreClicksFromBeforeShow(this.overlay);
    this.overlay.addEventListener("click", (event) => {
      this.hideRadialMenu();
      forwardClickToLayerBelow(event, this.lastPointerType);
      this.lastPointerType = null;
    });
    this.overlay.addEventListener("pointerdown", (event) => {
      this.lastPointerType = event.pointerType;
    });
    this.overlay.addEventListener("pointercancel", () => {
      this.lastPointerType = null;
    });
    this.overlay.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      this.hideRadialMenu();
    });

    this.wheel = el("div", "sov-wheel", this.overlay);
    el("i", "sov-wheel-leash", this.wheel);
    this.dial = el("div", "sov-wheel-dial", this.wheel);
    // Rings, ticks and cross hairs: each art direction shows its own.
    this.dial.innerHTML = `<i class="sov-wheel-disc"></i><i class="sov-wheel-sweep"></i>
      <svg viewBox="-100 -100 200 200" aria-hidden="true">
        <circle class="is-rim" r="98" pathLength="360"></circle>
        <circle class="is-ticks" r="93" pathLength="360"></circle>
        <circle class="is-marks" r="91" pathLength="360"></circle>
        <circle class="is-orbit" r="66" pathLength="360"></circle>
        <path class="is-cross" d="M-98 0H-78M78 0H98M0 -98V-78M0 78V98"></path>
      </svg>`;
    this.buildRim();
    el("i", "sov-wheel-needle", this.wheel);
    this.now = el("div", "sov-wheel-now", this.wheel);
    setText(
      el("b", "sov-wheel-now-title", this.now),
      translateText("radial_menu.now"),
    );
    this.now.addEventListener("click", (event) => event.stopPropagation());
    this.more = el("button", "sov-wheel-more", this.now);
    this.more.type = "button";
    this.more.tabIndex = -1;
    this.more.addEventListener("click", () => {
      playCue("ui/wheel-few");
      this.now.classList.add("is-all");
    });
    this.head = el("div", "sov-wheel-head", this.wheel);
    this.caption = el("div", "sov-wheel-caption", this.wheel);
    // Its button aside, the caption is text laid over the map.
    this.caption.addEventListener("click", (event) => {
      if (event.target instanceof HTMLButtonElement) event.stopPropagation();
    });
    this.centre = this.createSlot("sov-wheel-centre");
    document.body.appendChild(this.overlay);
  }

  /**
   * A touch tap on the map opens the wheel on pointerup, once the async
   * action lookup returns, but the browser sends that tap's click only
   * afterwards. When the wheel is up by then, the click lands on it: on the
   * overlay it would close it straight away, and on an item pick it. A click
   * is only a tap on the wheel if its press started there, so drop the others
   * before any of the wheel's own handlers see them.
   */
  private ignoreClicksFromBeforeShow(overlay: HTMLDivElement) {
    overlay.addEventListener(
      "pointerdown",
      () => {
        this.pressedSinceShown = true;
      },
      true,
    );
    overlay.addEventListener(
      "click",
      (event) => {
        if (this.pressedSinceShown) return;
        event.stopImmediatePropagation();
        event.preventDefault();
      },
      true,
    );
  }

  private createSlot(className: string): Slot {
    const button = el("button", className, this.wheel);
    button.type = "button";
    // The game's own keys keep working while the wheel is open.
    button.tabIndex = -1;
    const face = el("span", "sov-wheel-face", button);
    const icon = el("i", "sov-wheel-icon", face);
    const label = el("b", "sov-wheel-label", face);
    const note = el("small", "sov-wheel-note", face);
    const slot = { button, icon, label, note } as Slot;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.pick(slot, event);
    });
    button.addEventListener("pointerenter", () => this.hover(slot));
    button.addEventListener("pointerleave", () => {
      if (this.hovered === slot) this.hover(null);
    });
    return slot;
  }

  /** A line of the list: what to do, why now, and its price. */
  private createRow(): Slot {
    const button = el("button", "sov-wheel-row", this.now);
    button.type = "button";
    button.tabIndex = -1;
    const icon = el("i", "sov-wheel-icon", button);
    const lines = el("span", "sov-wheel-row-lines", button);
    const label = el("b", "", lines);
    const why = el("small", "", lines);
    const note = el("small", "sov-wheel-row-note", button);
    const slot = { button, icon, label, note, why } as Slot;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      this.pick(slot, event);
    });
    button.addEventListener("pointerenter", () => this.hover(slot));
    button.addEventListener("pointerleave", () => {
      if (this.hovered === slot) this.hover(null);
    });
    return slot;
  }

  // ---- The rim: how much of the forces goes ------------------------------

  private buildRim() {
    const holder = el("div", "sov-wheel-rim", this.wheel);
    holder.innerHTML = `<svg viewBox="-100 -100 200 200" aria-hidden="true">
      <circle r="100"></circle>
    </svg>`;
    this.rim = holder.querySelector("svg")!;
    this.bead = el("span", "sov-wheel-bead", holder);
    // Pressed anywhere on the rim, the bead comes and follows the pointer.
    let held: number | null = null;
    const turn = (event: PointerEvent) => {
      const x = event.clientX - parseFloat(this.wheel.style.left);
      const y = event.clientY - parseFloat(this.wheel.style.top);
      const at = ((Math.atan2(x, -y) / (2 * Math.PI)) * 100 + 100) % 100;
      const now = this.shownShare()?.percent ?? 0;
      // Past the top, it stops there instead of starting over.
      this.setShare(Math.abs(at - now) > 50 ? (now > 50 ? 100 : 0) : at);
    };
    holder.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      held = event.pointerId;
      holder.setPointerCapture(held);
      this.wheel.classList.add("is-turning");
      const now = this.shownShare()?.percent ?? 0;
      if (event.target !== this.bead || now === 0) turn(event);
    });
    holder.addEventListener("pointermove", (event) => {
      if (event.pointerId === held) turn(event);
    });
    const drop = (event: PointerEvent) => {
      if (event.pointerId !== held) return;
      held = null;
      this.wheel.classList.remove("is-turning");
    };
    holder.addEventListener("pointerup", drop);
    holder.addEventListener("pointercancel", drop);
    holder.addEventListener("click", (event) => event.stopPropagation());
    this.overlay.addEventListener("wheel", this.onScroll, { passive: false });
  }

  private onScroll = (event: WheelEvent) => {
    event.preventDefault();
    const share = this.shownShare();
    if (share === undefined) return;
    const by = event.deltaY === 0 ? event.deltaX : event.deltaY;
    // A mouse sends whole notches, of a size that changes with the browser.
    const whole = event.deltaMode !== 0 || Math.abs(by) >= NOTCH;
    this.scrolled = whole ? Math.sign(by) * NOTCH : this.scrolled + by;
    if (Math.abs(this.scrolled) < NOTCH) return;
    const up = this.scrolled < 0;
    this.scrolled = 0;
    // A rim cut in seven never falls quite on its notches.
    const step = share.step ?? SHARE_STEP;
    const notch = Math.round((share.percent / step) * 1e6) / 1e6;
    this.setShare((up ? Math.floor(notch) + 1 : Math.ceil(notch) - 1) * step);
  };

  /**
   * What the item under the cursor takes, or what the wheel does. On the first
   * ring only: nothing in the others takes a share.
   */
  private shownShare(): WheelShare | undefined {
    if (this.ringOf !== null) return undefined;
    return (this.hovered ?? this.pinned)?.item.share ?? this.model?.share;
  }

  private setShare(percent: number) {
    const share = this.shownShare();
    if (share === undefined) return;
    const step = share.step ?? SHARE_STEP;
    const last = Math.round(100 / step);
    const next = Math.max(1, Math.min(last, Math.round(percent / step))) * step;
    if (next === share.percent) return;
    playCue("ui/wheel-hover");
    share.set(next);
    this.onShare();
  }

  private drawShare() {
    const share = this.shownShare();
    this.wheel.classList.toggle("has-share", share !== undefined);
    if (share === undefined) {
      this.wheel.classList.remove("is-bead-up", "is-bead-down");
      return;
    }
    const { style } = this.wheel;
    const turn = (share.percent / 100) * 2 * Math.PI;
    const x = Math.sin(turn);
    const y = -Math.cos(turn);
    const label = share.label ?? renderPercent(share.percent);
    const wide = Math.max(BEAD.x, Math.ceil(label.length * 3.4) + 7);
    // Wholly outside the rim, whichever way it lies there.
    const out = Math.abs(x) * wide + Math.abs(y) * BEAD.y + BEAD.gap;
    style.setProperty("--share", `${share.percent}`);
    style.setProperty("--bead-x", x.toFixed(4));
    style.setProperty("--bead-y", y.toFixed(4));
    style.setProperty("--bead-out", `${out.toFixed(1)}px`);
    style.setProperty("--bead-half", `${wide}px`);
    // At the top and at the foot, the name or the caption makes room for it.
    this.wheel.classList.toggle("is-bead-up", y < -BEAD.near);
    this.wheel.classList.toggle("is-bead-down", y > BEAD.near);
    this.rim.parentElement!.dataset.tone = share.tone;
    setText(this.bead, label);
    this.bead.title = share.title;
  }

  // ---- The list: what is worth doing now ----------------------------------

  /**
   * The lines of the list keep the place they were given when the wheel
   * opened: what a line said goes grey when it is over, what is new comes
   * below. Nothing moves under the cursor. Past the third, they are folded
   * under a last one that says how many there are.
   */
  private drawNow() {
    const items = this.model?.now ?? [];
    const kept = this.rows.map(({ item }) => item.id);
    for (const row of this.rows) {
      const fresh = items.find(({ id }) => id === row.item.id);
      if (fresh !== undefined) this.fillRow(row, fresh);
      else if (row.item.off === undefined) {
        this.fillRow(row, {
          ...row.item,
          off: translateText("radial_menu.now_over"),
          calm: true,
        });
      }
    }
    for (const item of items) {
      if (kept.includes(item.id) || this.rows.length >= NOW_MOST) continue;
      const row = this.createRow();
      row.button.classList.toggle("is-extra", this.rows.length >= NOW_LINES);
      row.button.style.setProperty("--i", `${this.rows.length}`);
      this.fillRow(row, item);
      this.rows.push(row);
      if (this.rows.length === 1) this.place();
    }
    const count = Math.max(0, this.rows.length - NOW_LINES);
    this.more.hidden = count === 0;
    if (count > 0) {
      this.now.append(this.more);
      setText(this.more, translateText("radial_menu.now_more", { count }));
    }
    const shown = this.rows.length > 0 && this.ringOf === null;
    this.now.classList.toggle("is-shown", shown);
  }

  private fillRow(row: Slot, item: WheelItem) {
    this.fill(row, { ...item, label: item.title });
    setText(row.why!, item.off ?? item.why ?? "");
    row.why!.hidden = row.why!.textContent === "";
  }

  // ---- What it shows -----------------------------------------------------

  public setModel(model: WheelModel): void {
    this.model = model;
    if (this.visible) this.draw();
  }

  public isMenuVisible(): boolean {
    return this.visible;
  }

  /** The ring that is open: the item it belongs to, or null on the first. */
  public openRing(): string | null {
    return this.ringOf;
  }

  /** Moves to the ring behind an item of the first one, if it has one. */
  public openSubMenu(id: string): boolean {
    const item = this.model?.items.find((i) => i.id === id);
    if (!this.visible || item?.ring === undefined || item.off !== undefined) {
      return false;
    }
    if (item.ring().length === 0) return false;
    this.ringOf = id;
    this.draw();
    this.dealt(this.model?.items.find((i) => i.id === id)?.ring?.().length);
    return true;
  }

  private closeRing() {
    this.ringOf = null;
    this.ringOpenedBy = null;
    this.draw();
    this.dealt(this.model?.items.length);
  }

  /** The sound of `keys` buttons that come out one after the other, each at
   *  the moment its style deals it (hud-wheel.css, cues_ui.py). */
  private dealt(keys = 0): void {
    if (keys === 0 || prefersReducedMotion()) return;
    playCue(keyRoll(keys));
  }

  /** Draws the ring that is open, keeping every node that still fits. */
  private draw() {
    if (this.model === null) return;
    const { head, centre } = this.model;
    const parent = this.model.items.find((i) => i.id === this.ringOf);
    let items = this.model.items;
    if (this.ringOf !== null) {
      const ring = parent?.off === undefined ? parent?.ring?.() : undefined;
      if (ring === undefined || ring.length === 0) this.ringOf = null;
      else items = ring;
    }
    this.drawHead(head);
    this.fill(this.centre, this.ringOf === null ? centre : backItem(parent!));

    const key = `${this.ringOf ?? ""}:${items.map((i) => i.id).join()}`;
    if (key === this.wheel.dataset.key) {
      items.forEach((item, i) => this.fill(this.slots[i], item));
    } else {
      this.deal(items);
      this.wheel.dataset.key = key;
    }
    this.drawNow();
    this.drawShare();
    this.drawCaption();
  }

  /** Lays out a new set of items; the stylesheet brings them in. */
  private deal(items: WheelItem[]) {
    this.hovered = null;
    this.pinned = null;
    this.wheel.classList.remove("is-aiming");
    for (const { button } of this.slots) button.remove();
    const { size, radius, angles } = ringLayout(items.length);
    const style = this.wheel.style;
    style.setProperty("--size", `${size}px`);
    style.setProperty("--reach", `${radius + size / 2 + RIM}px`);
    this.wheel.dataset.level = this.ringOf === null ? "0" : "1";
    this.wheel.classList.toggle("is-dense", items.length > 6);
    this.slots = items.map((item, i) => {
      const slot = this.createSlot("sov-wheel-item");
      const a = (angles[i] * Math.PI) / 180;
      const own = slot.button.style;
      own.setProperty("--x", `${(Math.cos(a) * radius).toFixed(1)}px`);
      own.setProperty("--y", `${(Math.sin(a) * radius).toFixed(1)}px`);
      own.setProperty("--i", `${i}`);
      own.setProperty("--tilt", `${[-2.4, 1.6, -1.2, 2.6, -1.8][i % 5]}deg`);
      slot.button.dataset.angle = `${angles[i]}`;
      this.fill(slot, item);
      return slot;
    });
    this.place();
  }

  private fill(slot: Slot, item: WheelItem) {
    slot.item = item;
    const { button, icon, label, note } = slot;
    button.dataset.id = item.id;
    button.dataset.tone = item.tone;
    const off = item.off !== undefined;
    button.classList.toggle("is-off", off);
    button.classList.toggle("is-locked", off && item.locked === true);
    button.classList.toggle("is-urgent", !off && item.urgent === true);
    button.classList.toggle("has-ring", !off && item.ring !== undefined);
    button.classList.toggle("has-left", item.left !== undefined);
    button.setAttribute("aria-disabled", `${off}`);
    button.setAttribute("aria-label", item.title);
    if (item.left !== undefined) {
      button.style.setProperty("--left", item.left.toFixed(3));
    }
    const drawing = `url("${item.icon}")`;
    if (icon.dataset.src !== item.icon) {
      icon.dataset.src = item.icon;
      icon.style.setProperty("--icon", drawing);
    }
    setText(label, item.label);
    const small = item.snag ?? item.note;
    button.classList.toggle("is-snag", off && item.snag !== undefined);
    setText(note, small ?? "");
    note.hidden = small === undefined;
  }

  private drawHead(head: WheelHead) {
    const key = JSON.stringify(head);
    if (this.head.dataset.key === key) return;
    this.head.dataset.key = key;
    this.head.dataset.tone = head.tone;
    this.head.replaceChildren();
    if (head.flag !== undefined) {
      const flag = el("img", "sov-wheel-flag", this.head);
      flag.src = head.flag;
      flag.alt = "";
    } else if (head.color !== undefined) {
      const swatch = el("i", "sov-wheel-swatch", this.head);
      swatch.style.background = head.color;
    }
    const lines = el("span", "sov-wheel-who", this.head);
    setText(el("b", "", lines), head.name);
    setText(el("small", "", lines), head.state);
  }

  /** What the item under the cursor does; at rest, what the centre does. */
  private drawCaption() {
    let slot = this.hovered ?? this.pinned ?? this.centre;
    // A line of the list says it all by itself, unless it has more to tell.
    if (slot.why !== undefined && slot.item.detail === undefined) {
      if (slot.item.off === undefined) slot = this.centre;
    }
    this.showPlan(slot.item.plan ?? null);
    const { title, detail, off, calm, fix } = slot.item;
    // The button is only within reach once the refusal was clicked: on the
    // way to it, the cursor crosses other items.
    const button = slot === this.pinned && this.hovered === null ? fix : null;
    const key = JSON.stringify([title, off ?? detail ?? "", button?.label]);
    this.caption.classList.toggle(
      "is-refusal",
      off !== undefined && calm !== true,
    );
    if (this.caption.dataset.key === key) return;
    this.caption.dataset.key = key;
    this.caption.replaceChildren();
    setText(el("b", "", this.caption), title);
    const line = off ?? detail;
    if (line !== undefined && line !== "") {
      setText(el("span", "", this.caption), line);
    }
    if (button) {
      const act = el("button", "da-btn sov-wheel-fix", this.caption);
      act.type = "button";
      act.tabIndex = -1;
      setText(act, button.label);
      act.addEventListener("click", () => {
        this.hideRadialMenu(true);
        button.run();
      });
    }
  }

  /** "Ma flotte" and the map show the order aimed at, for as long as it is. */
  private showPlan(plan: FleetPlan | null) {
    const key = plan === null ? "" : JSON.stringify(plan);
    if (key === this.planned) return;
    this.planned = key;
    this.eventBus.emit(new FleetPlannedEvent(plan));
  }
  private planned = "";

  private hover(slot: Slot | null) {
    if (
      slot !== null &&
      slot !== this.hovered &&
      performance.now() - this.shownAt > OPENING_MS
    ) {
      playCue("ui/wheel-hover");
    }
    this.hovered = slot;
    const angle = slot?.button.dataset.angle;
    this.wheel.classList.toggle("is-aiming", angle !== undefined);
    if (slot !== null && angle !== undefined) {
      // The short way round, however many turns it already made.
      const turn = ((Number(angle) - this.needle + 540) % 360) - 180;
      this.needle += turn < -180 ? turn + 360 : turn;
      this.wheel.style.setProperty("--needle", `${this.needle}deg`);
      this.wheel.dataset.aim = slot.button.dataset.tone;
    }
    this.drawShare();
    this.drawCaption();
  }

  // ---- Clicks ------------------------------------------------------------

  private pick(slot: Slot, event: MouseEvent) {
    if (!this.visible) return;
    if (isSecondClick(this.ringOpenedBy, event)) return;
    this.ringOpenedBy = null;
    const { item, button } = slot;
    if (slot === this.centre && this.ringOf !== null) {
      playCue("ui/wheel-pick");
      this.closeRing();
      return;
    }
    if (item.off !== undefined) {
      this.pinned = slot;
      this.hovered = null;
      this.drawCaption();
      replay(button, "is-refused");
      playCue("ui/wheel-blocked");
      return;
    }
    playCue("ui/wheel-pick");
    if (item.ring !== undefined) {
      if (this.openSubMenu(item.id)) this.ringOpenedBy = clickAt(event);
      return;
    }
    if (item.stay === true) {
      replay(button, "is-taken");
      item.run?.();
      return;
    }
    button.classList.add("is-picked");
    // Gone first: what it opens (a sheet, a dialog) must not be closed by it.
    this.hideRadialMenu(true);
    item.run?.();
  }

  // ---- Coming and going --------------------------------------------------

  public showRadialMenu(x: number, y: number): void {
    if (performance.now() - this.lastHideTime < REOPEN_COOLDOWN_MS) return;
    if (this.model === null) return;
    if (this.leaving !== null) {
      window.clearTimeout(this.leaving);
      this.leaving = null;
    }
    this.pressedSinceShown = false;
    this.ringOpenedBy = null;
    this.ringOf = null;
    this.anchor = { x, y };
    this.visible = true;
    this.overlay.style.display = "block";
    this.wheel.className = "sov-wheel";
    this.wheel.classList.toggle("is-still", prefersReducedMotion());
    this.centre.button.classList.remove("is-picked");
    delete this.wheel.dataset.key;
    for (const { button } of this.rows) button.remove();
    this.rows = [];
    this.now.classList.remove("is-all");
    this.scrolled = 0;
    this.draw();
    // Under the cursor as it opens: no pointerenter will say so.
    if (this.lastPointerType !== "touch") this.drawCaption();
    replay(this.wheel, "is-opening");
    this.shownAt = performance.now();
    playCue("ui/wheel-open");
    this.dealt(this.model.items.length);
  }

  /** `picked`: it goes because a button was taken, which was heard. */
  public hideRadialMenu(picked = false): void {
    if (!this.visible) return;
    if (!picked) playCue("ui/wheel-close");
    this.visible = false;
    this.lastHideTime = performance.now();
    this.eventBus.emit(new CloseRadialMenuEvent());
    this.showPlan(null);
    this.wheel.classList.remove("is-opening", "is-aiming");
    const gone = () => {
      this.leaving = null;
      this.overlay.style.display = "none";
      this.wheel.classList.remove("is-leaving");
    };
    if (prefersReducedMotion()) {
      gone();
      return;
    }
    // On its way out it lets every click through (hud-wheel.css).
    this.wheel.classList.add("is-leaving");
    this.leaving = window.setTimeout(gone, LEAVE_MS);
  }

  /**
   * The list goes to the right, unless only the left has room for it, or the
   * right is where the panels are.
   */
  private listGoesLeft(list: number): boolean {
    const { x, y } = this.anchor;
    const right = x + list + EDGE <= window.innerWidth;
    const left = x - list - EDGE >= 0;
    if (right !== left) return left;
    const inner = list - NOW_WIDTH;
    return panelsOver(x - list, y) < panelsOver(x + inner, y);
  }

  /** Centres the wheel on the click, or as close as the window allows. */
  private place = () => {
    if (!this.visible) return;
    const reach = parseFloat(this.wheel.style.getPropertyValue("--reach"));
    const fit = (at: number, before: number, after: number, size: number) => {
      const low = before + EDGE;
      const high = size - after - EDGE;
      return low > high ? size / 2 : Math.max(low, Math.min(high, at));
    };
    const side = Math.max(reach, SIDE_ROOM);
    const list = this.rows.length === 0 ? 0 : reach + NOW_GAP + NOW_WIDTH;
    const width = window.innerWidth;
    const left = list > 0 && this.listGoesLeft(list);
    this.now.dataset.side = left ? "left" : "right";
    const x = fit(
      this.anchor.x,
      left ? Math.max(side, list) : side,
      left ? side : Math.max(side, list),
      width,
    );
    const y = fit(
      this.anchor.y,
      reach + HEAD_ROOM,
      reach + CAPTION_ROOM,
      window.innerHeight,
    );
    const { style } = this.wheel;
    style.left = `${x}px`;
    style.top = `${y}px`;
    // Pushed away from the edge, it stays tied to the spot it is about.
    const dx = this.anchor.x - x;
    const dy = this.anchor.y - y;
    const away = Math.hypot(dx, dy);
    this.wheel.classList.toggle("is-tied", away > 24);
    style.setProperty("--tie", `${away.toFixed(1)}px`);
    style.setProperty(
      "--tie-angle",
      `${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)}deg`,
    );
  };
}

/**
 * How much of the list would lie over a panel of the screen, put with its left
 * side at `x` and its middle at `y`: spots under which something else than the
 * map takes the pointer.
 */
function panelsOver(x: number, y: number): number {
  if (typeof document.elementsFromPoint !== "function") return 0;
  let count = 0;
  for (const dx of [0.1, 0.5, 0.9]) {
    for (const dy of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const under = document
        .elementsFromPoint(x + dx * NOW_WIDTH, y + dy * NOW_HEIGHT)
        .find((node) => node.closest(".radial-menu-container") === null);
      const map =
        under === undefined ||
        under instanceof HTMLCanvasElement ||
        under === document.body ||
        under === document.documentElement;
      if (!map) count++;
    }
  }
  return count;
}

function keyRoll(keys: number): SoundEffect {
  if (keys <= 5) return "ui/wheel-few";
  return keys <= 9 ? "ui/wheel-some" : "ui/wheel-many";
}

/** Plays a class's animation again, even if it is already on. */
function replay(node: HTMLElement, className: string) {
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
}

/** The middle of a second ring: the way back, and whose ring it is. */
function backItem(parent: WheelItem): WheelItem {
  return {
    id: "back",
    icon: uiIconUrl("arrow-left"),
    tone: "info",
    label: translateText("radial_menu.back"),
    title: parent.title,
    detail: parent.detail,
  };
}
