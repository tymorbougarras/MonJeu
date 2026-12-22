import { html, LitElement, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { classMap } from "lit/directives/class-map.js";
import "../../components/OfIcon";
import type { OfIconName } from "../../components/OfIcon";
import { playDaLeave } from "../../sovnation/Da";
import "../../styles/da/hud-cheats.css";
import { translateText } from "../../Utils";
import { CheatDesk, type CheatPlace } from "../CheatDesk";
import { EYES, type Eye } from "../CheatEyes";
import type { CheatArrival } from "../CheatRestart";
import { type CheatTool, CheatTools, eventName } from "../CheatTools";
import { TimeTravel } from "../TimeTravel";
import { unitName } from "../UnitFaces";
import "./CountryPick";
import "./MapTab";
import "./MeTab";
import "./NationsTab";
import { loadPicks, type Picks, savePicks, type Tab, TABS } from "./Picks";
import { ShowTab } from "./ShowTab";
import "./TimeTab";
import "./ToolsTab";

const TAB_ICONS: Record<Tab, OfIconName> = {
  me: "flask",
  map: "map",
  nations: "nation",
  time: "clock",
  show: "sparkle",
  tools: "wrench",
};

/** Where the window stands: against the right edge, or where it was left. */
interface Spot {
  docked: boolean;
  /** Its top left corner, in the interface's own pixels. */
  x: number;
  y: number;
  folded: boolean;
}

const SPOT_KEY = "sov-cheat-window";
const DOCKED: Spot = { docked: true, x: 0, y: 0, folded: false };
/** Room kept between a floating window and the edges. */
const MARGIN = 6;
/** The words at the foot give way to the usual hint after this (ms). */
const NOTE_MS = 6000;
/** The interface is hidden: how to get it back shows this long (ms). */
const BARE_HINT_MS = 2600;

/**
 * The solo test panel: a rail of six tabs and the window beside it. Loaded
 * the first time it is opened (hud/layers/CheatPanel.ts), so a normal game
 * carries none of it.
 */
@customElement("cheat-console")
export class CheatConsole extends LitElement {
  @property({ attribute: false }) place!: CheatPlace;

  @state() private open = false;
  @state() private spot: Spot = loadSpot();
  @state() private picks: Picks = loadPicks();
  private desk!: CheatDesk;
  private tools!: CheatTools;
  private travel!: TimeTravel;
  private drag: { id: number; dx: number; dy: number } | null = null;
  private noteTimer: ReturnType<typeof setTimeout> | null = null;
  @state() private noteShown = 0;
  private noteSeen = 0;
  @state() private bareness: "off" | "hint" | "on" = "off";

  createRenderRoot() {
    return this;
  }

  /** Once, before it is shown. */
  begin(place: CheatPlace): void {
    this.place = place;
    this.desk = new CheatDesk(place);
    this.tools = new CheatTools(this.desk);
    this.travel = new TimeTravel(this.desk);
    this.desk.watch(() => this.onChange());
    this.addEventListener("cheat-bare", () => this.setBare(true));
    this.addEventListener("mousedown", this.onMouseDown);
    this.addEventListener("change", this.onFieldChange);
    window.addEventListener("resize", this.onResize);
  }

  dispose(): void {
    this.travel.dispose();
    this.tools.dispose();
    this.desk.dispose();
    ShowTab.letGoOfTheSun();
    this.setBare(false);
    window.removeEventListener("resize", this.onResize);
    if (this.noteTimer !== null) clearTimeout(this.noteTimer);
    document.body.classList.remove("sov-cheats-docked");
    document.body.style.removeProperty("--sov-cheats-w");
    this.remove();
  }

  tick(): void {
    this.desk.tick();
  }

  // --------------------------------------------------------- open and close

  get isOpen(): boolean {
    return this.open;
  }

  show(tab?: Tab): void {
    if (this.bareness !== "off") this.setBare(false);
    if (tab !== undefined && tab !== this.picks.tab) this.pick({ tab });
    this.open = true;
    if (this.spot.folded) this.move({ folded: false });
  }

  /** The tool in hand stays: only the panel leaves the map free. */
  async hide(): Promise<void> {
    if (!this.open) return;
    const el = this.querySelector(".ct");
    if (el !== null) await playDaLeave(el);
    this.open = false;
  }

  toggle(): void {
    if (this.bareness !== "off") this.setBare(false);
    else if (this.open) void this.hide();
    else this.show();
  }

  /** Back from another state of the game (CheatRestart.ts). */
  arrive(arrival: CheatArrival): void {
    this.desk.eyes.set(
      EYES.filter((e: Eye) => arrival.eyes?.includes(e) ?? false),
    );
    if (arrival.tab !== null) {
      this.show(TABS.find((t) => t === arrival.tab));
    }
    if (arrival.welcome !== null) this.desk.say(arrival.welcome, "good");
  }

  /** The interface is out of sight: a key brings it back. */
  get isBare(): boolean {
    return this.bareness !== "off";
  }

  setBare(on: boolean): void {
    document.body.classList.toggle("sov-bare", on);
    this.bareness = on ? "hint" : "off";
    if (!on) return;
    this.tools.drop();
    setTimeout(() => {
      if (this.bareness === "hint") this.bareness = "on";
    }, BARE_HINT_MS);
  }

  // ------------------------------------------------------------- listeners

  private onChange(): void {
    const note = this.desk.note;
    if (note !== null && note.key !== this.noteSeen) {
      this.noteSeen = this.noteShown = note.key;
      if (this.noteTimer !== null) clearTimeout(this.noteTimer);
      this.noteTimer = setTimeout(() => (this.noteShown = 0), NOTE_MS);
    }
    this.requestUpdate();
  }

  /** The keyboard stays with the game: a click on a button doesn't take it. */
  private onMouseDown = (e: MouseEvent): void => {
    const target = e.target as HTMLElement;
    if (target.closest("input, textarea, label") !== null) return;
    e.preventDefault();
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && this.contains(focused)) {
      focused.blur();
    }
  };

  private onFieldChange = (e: Event): void => {
    const target = e.target as HTMLInputElement;
    if (target.type === "range") target.blur();
  };

  private onResize = (): void => {
    if (!this.spot.docked) this.move({});
  };

  // ---------------------------------------------------------------- window

  private pick = (some: Partial<Picks>): void => {
    this.picks = { ...this.picks, ...some };
    savePicks(this.picks);
  };

  private zoom(): number {
    const zoom = Number(
      getComputedStyle(this).getPropertyValue("--hud-zoom") || 1,
    );
    return zoom > 0 ? zoom : 1;
  }

  private move(some: Partial<Spot>): void {
    const spot = { ...this.spot, ...some };
    if (!spot.docked) {
      const box = this.querySelector<HTMLElement>(".ct");
      const zoom = this.zoom();
      const w = window.innerWidth / zoom - (box?.offsetWidth ?? 0) - MARGIN;
      // At least its head stays in reach.
      const h = window.innerHeight / zoom - 120;
      spot.x = Math.max(MARGIN, Math.min(spot.x, w));
      spot.y = Math.max(MARGIN, Math.min(spot.y, h));
    }
    this.spot = spot;
    saveSpot(spot);
  }

  private onDragStart = (e: PointerEvent): void => {
    if (e.button !== 0 || (e.target as Element).closest("button") !== null) {
      return;
    }
    const box = this.querySelector(".ct")!.getBoundingClientRect();
    this.drag = {
      id: e.pointerId,
      dx: e.clientX - box.left,
      dy: e.clientY - box.top,
    };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  };

  private onDrag = (e: PointerEvent): void => {
    if (this.drag?.id !== e.pointerId) return;
    const zoom = this.zoom();
    this.move({
      docked: false,
      x: (e.clientX - this.drag.dx) / zoom,
      y: (e.clientY - this.drag.dy) / zoom,
    });
  };

  private onDragEnd = (e: PointerEvent): void => {
    if (this.drag?.id === e.pointerId) this.drag = null;
  };

  protected updated(): void {
    const docked = this.open && this.spot.docked && this.bareness === "off";
    document.body.classList.toggle("sov-cheats-docked", docked);
    const box = this.querySelector<HTMLElement>(".ct");
    if (docked && box !== null) {
      const wide = `${box.offsetWidth * this.zoom() + 10}px`;
      document.body.style.setProperty("--sov-cheats-w", wide);
    }
  }

  // ---------------------------------------------------------------- render

  render() {
    if (this.bareness !== "off") {
      return this.bareness === "hint"
        ? html`<div class="ct-bare-hint">
            ${translateText("cheat_panel.bare_hint")}
          </div>`
        : nothing;
    }
    const active = this.desk.active();
    if (!this.open) return this.handle(active.length);
    const { docked, folded, x, y } = this.spot;
    return html`<div
      class=${classMap({
        ct: true,
        "is-docked": docked,
        "is-folded": folded,
      })}
      style=${docked ? "" : `left:${x}px;top:${y}px`}
      role="complementary"
      aria-label=${translateText("cheat_panel.title")}
    >
      ${this.rail()} ${folded ? nothing : this.panel(active)}
    </div>`;
  }

  /** What is left of a closed panel: a tongue at the edge of the screen. */
  private handle(cheats: number): TemplateResult {
    return html`<button
      type="button"
      class="ct-handle"
      title=${translateText("cheat_panel.reopen")}
      aria-label=${translateText("cheat_panel.reopen")}
      @click=${() => this.show()}
    >
      <of-icon name="flask" .size=${16}></of-icon>
      ${cheats === 0 ? nothing : html`<b class="da-num">${cheats}</b>`}
    </button>`;
  }

  private rail(): TemplateResult {
    const { folded } = this.spot;
    return html`<nav class="ct-rail">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label=${translateText("cheat_panel.title")}
      >
        ${TABS.map(
          (tab) =>
            html`<button
              type="button"
              role="tab"
              data-tab=${tab}
              aria-selected=${!folded && tab === this.picks.tab}
              @click=${() => {
                const same = !folded && tab === this.picks.tab;
                if (!same) this.pick({ tab });
                this.move({ folded: same });
              }}
            >
              <of-icon .name=${TAB_ICONS[tab]} .size=${17}></of-icon>
              <span>${translateText(`cheat_panel.tab.${tab}`)}</span>
            </button>`,
        )}
      </div>
      <button
        type="button"
        class="ct-rail-fold"
        title=${translateText(
          folded ? "cheat_panel.unfold" : "cheat_panel.fold",
        )}
        aria-label=${translateText(
          folded ? "cheat_panel.unfold" : "cheat_panel.fold",
        )}
        aria-expanded=${!folded}
        @click=${() => this.move({ folded: !folded })}
      >
        <of-icon name="chevron-right" .size=${11}></of-icon>
      </button>
    </nav>`;
  }

  private panel(active: ReturnType<CheatDesk["active"]>): TemplateResult {
    const { tab } = this.picks;
    return html`<section class="ct-window">
      <header
        class="ct-head"
        @pointerdown=${this.onDragStart}
        @pointermove=${this.onDrag}
        @pointerup=${this.onDragEnd}
        @pointercancel=${this.onDragEnd}
        @dblclick=${() => this.move({ docked: true })}
      >
        <div>
          <span class="da-lab">${translateText("cheat_panel.title")}</span>
          <h2>${translateText(`cheat_panel.tab_title.${tab}`)}</h2>
        </div>
        ${
          this.spot.docked
            ? nothing
            : html`<button
                type="button"
                title=${translateText("cheat_panel.dock")}
                aria-label=${translateText("cheat_panel.dock")}
                @click=${() => this.move({ docked: true })}
              >
                <of-icon name="max" .size=${12} class="ct-dock"></of-icon>
              </button>`
        }
        <button
          type="button"
          class="ct-close"
          title=${translateText("cheat_panel.close")}
          aria-label=${translateText("cheat_panel.close")}
          @click=${() => void this.hide()}
        >
          <of-icon name="close" .size=${12}></of-icon>
        </button>
      </header>
      ${active.length === 0 ? nothing : this.chips(active)}
      <div class="ct-body" data-tab=${tab}>${this.tab(tab)}</div>
      ${this.foot()}
    </section>`;
  }

  private chips(active: ReturnType<CheatDesk["active"]>): TemplateResult {
    return html`<div class="ct-on">
      <button
        type="button"
        class="ct-reset"
        title=${translateText("cheat_panel.reset_hint")}
        @click=${() => {
          this.desk.reset();
          this.desk.eyes.set([]);
        }}
      >
        <of-icon name="replay" .size=${11}></of-icon>
        ${translateText("cheat_panel.reset")}
      </button>
      ${active.map(
        (a) =>
          html`<button
            type="button"
            class="ct-chip"
            data-on=${a.id}
            title=${translateText("cheat_panel.switch_off")}
            @click=${a.off}
          >
            ${a.text}<of-icon name="close" .size=${8}></of-icon>
          </button>`,
      )}
    </div>`;
  }

  private tab(tab: Tab): TemplateResult {
    const { desk, tools, travel, picks, pick } = this;
    switch (tab) {
      case "me":
        return html`<cheat-tab-me
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-me>`;
      case "map":
        return html`<cheat-tab-map
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-map>`;
      case "nations":
        return html`<cheat-tab-nations
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-nations>`;
      case "time":
        return html`<cheat-tab-time
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-time>`;
      case "show":
        return html`<cheat-tab-show
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-show>`;
      case "tools":
        return html`<cheat-tab-tools
          .desk=${desk}
          .tools=${tools}
          .travel=${travel}
          .picks=${picks}
          .keep=${pick}
        ></cheat-tab-tools>`;
    }
  }

  private foot(): TemplateResult {
    const tool = this.tools.current;
    const note = this.noteShown > 0 ? this.desk.note : null;
    return html`<footer class="ct-foot">
      ${
        tool === null
          ? nothing
          : html`<div class="ct-hand">
              <of-icon name="place" .size=${13}></of-icon>
              <span>${toolText(tool, this.desk)}</span>
              <button type="button" @click=${() => this.tools.drop()}>
                ${translateText("cheat_panel.put_down")}
                <kbd class="da-key">${translateText("cheat_panel.escape")}</kbd>
              </button>
            </div>`
      }
      ${
        note === null
          ? tool === null
            ? html`<p class="ct-hint">
                <kbd class="da-key">Tab</kbd>
                ${translateText("cheat_panel.tab_hint")}
              </p>`
            : nothing
          : html`<p class="ct-note-line" data-tone=${note.tone} role="status">
              <of-icon
                .name=${note.tone === "bad" ? "warning" : note.tone === "good" ? "check" : "info"}
                .size=${12}
              ></of-icon>
              ${note.text}
            </p>`
      }
    </footer>`;
  }
}

/** What a click on the map does now, in a few words. */
function toolText(tool: CheatTool, desk: CheatDesk): string {
  const name = (id: string | null) =>
    desk.player(id)?.displayName() ?? translateText("cheat_panel.nobody_land");
  switch (tool.kind) {
    case "place":
      return `${unitName(tool.unit)} · ${name(tool.player)}`;
    case "paint":
      return `${translateText("cheat_panel.way.paint")} · ${name(tool.player)}`;
    case "edit":
      return translateText(`cheat_panel.edit.${tool.edit}`);
    case "attack":
      return `${translateText(`cheat_panel.attack.${tool.attack}`)} · ${name(tool.player)}`;
    case "influence":
      return `${translateText(`influence.name.${tool.influence}`)} · ${name(tool.player)}`;
    case "event":
      return eventName(tool.event);
    case "show":
      return translateText(`cheat_panel.show.${tool.show}`);
    case "pick":
      return translateText("cheat_panel.tool.pick");
    case "revive":
      return translateText("cheat_panel.tool.revive");
  }
}

function loadSpot(): Spot {
  try {
    const kept = JSON.parse(localStorage.getItem(SPOT_KEY) ?? "{}") as object;
    return { ...DOCKED, ...kept };
  } catch {
    return DOCKED;
  }
}

function saveSpot(spot: Spot): void {
  try {
    localStorage.setItem(SPOT_KEY, JSON.stringify(spot));
  } catch {
    // Not kept: next time it opens against the edge.
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "cheat-console": CheatConsole;
  }
}
