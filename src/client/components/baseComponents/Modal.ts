import { LitElement, PropertyValues, html } from "lit";
import { customElement, property, query, state } from "lit/decorators.js";
import { drawerCue } from "../../sound/DeskSounds";
import { daLeave, playDaLeave } from "../../sovnation/Da";
import {
  onReducedMotionChange,
  prefersReducedMotion,
} from "../../utilities/ReducedMotion";
import { translateText } from "../../Utils";
import { documentStylesSheet } from "./SharedStyles";
import { giveKeysBack, keepKeysIn } from "./WindowKeys";
import "../OfIcon";

export type OModalTab = { key: string; label: string };

@customElement("o-modal")
export class OModal extends LitElement {
  static styles = [documentStylesSheet()];

  @state() public isModalOpen = false;

  // Closed, and still drawn while it plays its exit (leave()).
  @state() private leaving = false;
  // Which closing the exit belongs to: opening again makes it stale.
  private closing = 0;

  /** What the keyboard was on before the window opened. */
  private focusBefore: Element | null = null;

  // The page's motion-reduce variants look for reduce-motion on an ancestor,
  // and <html> isn't one inside this shadow root: the <aside> carries it too.
  @state() private reduceMotion = prefersReducedMotion();
  private stopFollowingMotion?: () => void;

  @query("[data-modal-scroll]") private scrollContainer?: HTMLElement;

  static openCount = 0;

  @property({ type: Boolean })
  public inline = false;

  @property({ type: Boolean })
  public alwaysMaximized = false;

  @property({ type: Boolean })
  public hideCloseButton = false;

  @property({ type: String })
  public title = "";

  @property({ type: Boolean })
  public hideHeader = false;

  @property({ type: String })
  public maxWidth = "";

  /** A left-aligned panel that lets pointer events pass through to the map. */
  @property({ type: Boolean })
  public sidePanel = false;

  /** A short notice: a card as tall as its content, even on small screens. */
  @property({ type: Boolean })
  public fitContent = false;

  @property({ type: Array })
  public tabs: OModalTab[] = [];

  @property({ type: String })
  public activeTab = "";

  @property({ attribute: false })
  public onTabChange?: (key: string) => void;

  @property({ type: Boolean }) public showScrollToTop = false;
  @state() private showScrollTopButton = false;
  private scrollingToTop = false;
  private lastScrollTop = 0;
  private backdropMouseDown = false;
  private backdropMouseUp: boolean | null = null;

  public onClose?: () => void;

  /** Called when a closed window has left the screen, after its exit. */
  public onLeft?: () => void;

  /** Whether the window is closed but still seen on its way out. */
  public get isLeaving(): boolean {
    return this.leaving;
  }

  public resetScrollToTop(): void {
    this.scrollingToTop = false;
    this.showScrollTopButton = false;
    this.lastScrollTop = 0;
  }

  public syncScrollToTop(): void {
    const scrollTop = this.scrollContainer?.scrollTop ?? 0;
    this.scrollingToTop = false;
    this.lastScrollTop = scrollTop;
    this.showScrollTopButton = this.showScrollToTop && scrollTop > 200;
  }

  private handleBackdropMouseDown = (e: MouseEvent): void => {
    this.backdropMouseDown = e.target === e.currentTarget;
    this.backdropMouseUp = null;
  };

  private handleBackdropMouseUp = (e: MouseEvent): void => {
    this.backdropMouseUp = e.target === e.currentTarget;
  };

  private handleBackdropClick = (e: MouseEvent): void => {
    const startedOnBackdrop = this.backdropMouseDown;
    const endedOnBackdrop = this.backdropMouseUp;
    this.backdropMouseDown = false;
    this.backdropMouseUp = null;
    if (
      startedOnBackdrop &&
      endedOnBackdrop !== false &&
      e.target === e.currentTarget
    ) {
      this.close();
    }
  };

  public open() {
    if (!this.isModalOpen) {
      this.backdropMouseDown = false;
      this.backdropMouseUp = null;
      if (!this.inline) {
        OModal.openCount = OModal.openCount + 1;
        if (OModal.openCount === 1) document.body.style.overflow = "hidden";
        // The map stays in play beside a side panel, and its keys with it.
        if (!this.sidePanel) keepKeysIn(this);
      }
      this.comeBack();
      this.isModalOpen = true;
      if (!this.inline && !this.sidePanel) void this.takeFocus();
      drawerCue("open");
    }
  }

  /**
   * The keyboard goes with the window: the arrows scroll it, Tab walks its own
   * controls, and Space no longer presses the button that opened it.
   */
  private async takeFocus(): Promise<void> {
    const before = document.activeElement;
    // Not a button the mouse pressed: Space must stay the game's.
    this.focusBefore = before?.matches(":focus-visible") ? before : null;
    await this.updateComplete;
    // Closed meanwhile, or something in it asked for the focus already.
    if (!this.isModalOpen || this.contains(document.activeElement)) return;
    this.scrollContainer?.focus({ preventScroll: true });
  }

  /** The keyboard goes back where it was, unless it went elsewhere meanwhile. */
  private giveFocusBack(): void {
    const before = this.focusBefore;
    this.focusBefore = null;
    const now = document.activeElement;
    const free = now === null || now === document.body || this.contains(now);
    if (free && before instanceof HTMLElement && before.isConnected) {
      before.focus({ preventScroll: true });
    }
  }

  /** Opened again before its exit was over: the window stays. */
  private comeBack(): void {
    this.closing++;
    if (!this.leaving) return;
    this.leaving = false;
    const shell = this.renderRoot.querySelector("aside");
    for (const el of [shell, shell?.firstElementChild]) {
      for (const motion of el?.getAnimations() ?? []) motion.cancel();
    }
  }

  /**
   * The window leaves the art direction's own way. For everyone else it is
   * closed already: only its drawing stays until the exit is over, out of
   * reach of the mouse and the keyboard.
   */
  private async leave(): Promise<void> {
    const shell = this.renderRoot.querySelector("aside");
    const panel = shell?.firstElementChild;
    const motion = daLeave();
    if (!shell || !panel || motion === null) return;
    if (typeof shell.animate !== "function") return;
    const closing = ++this.closing;
    this.leaving = true;
    shell.animate(
      [{ opacity: 1 }, { opacity: 1, offset: 0.4 }, { opacity: 0 }],
      {
        duration: motion.options.duration,
        fill: "forwards",
      },
    );
    await playDaLeave(panel);
    if (closing !== this.closing) return;
    this.leaving = false;
    this.onLeft?.();
  }

  public close() {
    if (this.isModalOpen) {
      this.isModalOpen = false;
      drawerCue("close");
      this.resetScrollToTop();
      giveKeysBack(this);
      this.giveFocusBack();
      this.onClose?.();
      if (!this.inline) {
        OModal.openCount = Math.max(0, OModal.openCount - 1);
        if (OModal.openCount === 0) document.body.style.overflow = "";
        void this.leave();
      }
    }
  }

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    // A tab opened directly (a link, the last tab used) may sit past the edge
    // of a scrolled tab row: scroll the row, and only the row, to it.
    // scrollIntoView would also scroll the modal's content and the page.
    if (!changed.has("activeTab") || !this.activeTab) return;
    const row = this.renderRoot.querySelector<HTMLElement>('[role="tablist"]');
    if (row === null || row.scrollWidth <= row.clientWidth) return;
    const tab = [...row.querySelectorAll<HTMLElement>('[role="tab"]')].find(
      (t) => t.dataset.key === this.activeTab,
    );
    if (tab === undefined) return;
    const rowBox = row.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    if (tabBox.left < rowBox.left) {
      row.scrollLeft += tabBox.left - rowBox.left;
    } else if (tabBox.right > rowBox.right) {
      row.scrollLeft += tabBox.right - rowBox.right;
    }
  }

  public getScrollTop(): number {
    return this.scrollContainer?.scrollTop ?? 0;
  }

  public setScrollTop(scrollTop: number): void {
    if (this.scrollContainer) {
      this.scrollContainer.scrollTop = scrollTop;
    }
  }

  private handleScroll(e: Event) {
    if (!this.showScrollToTop) return;
    const target = e.currentTarget as HTMLElement;
    const { scrollTop } = target;
    if (this.scrollingToTop) {
      if (scrollTop > this.lastScrollTop || scrollTop <= 200) {
        this.scrollingToTop = false;
      } else {
        this.lastScrollTop = scrollTop;
        return;
      }
    }
    this.lastScrollTop = scrollTop;
    this.showScrollTopButton = scrollTop > 200;
  }

  private handleScrollEnd(e: Event) {
    if (!this.showScrollToTop) return;
    this.scrollingToTop = false;
    this.showScrollTopButton = (e.currentTarget as HTMLElement).scrollTop > 200;
  }

  private scrollToTop() {
    this.scrollingToTop = true;
    this.showScrollTopButton = false;
    this.lastScrollTop = this.scrollContainer?.scrollTop ?? 0;
    // The button unmounts on this click; keep keyboard focus inside the modal.
    this.scrollContainer?.focus({ preventScroll: true });
    this.scrollContainer?.scrollTo({
      top: 0,
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }

  connectedCallback() {
    super.connectedCallback();
    this.reduceMotion = prefersReducedMotion();
    this.stopFollowingMotion = onReducedMotionChange(() => {
      this.reduceMotion = prefersReducedMotion();
    });
  }

  disconnectedCallback() {
    this.stopFollowingMotion?.();
    this.stopFollowingMotion = undefined;
    giveKeysBack(this);
    // Ensure global counter is decremented if this modal is removed while open.
    if (this.isModalOpen && !this.inline) {
      OModal.openCount = Math.max(0, OModal.openCount - 1);
      if (OModal.openCount === 0) document.body.style.overflow = "";
    }
    super.disconnectedCallback();
  }

  private handleTabClick(key: string) {
    this.onTabChange?.(key);
  }

  private renderTabs() {
    // One row that scrolls sideways when the tabs don't fit, instead of
    // wrapping onto a second row. The auto margins on the first and last tab
    // centre the row when it fits, and unlike justify-center they never push
    // a tab off the left edge out of reach. Below sm the tabs are compact
    // (smaller, less tracked, less padded labels, still 40px tall) so five
    // fit across a 360px phone; the scroll is left for narrower screens and
    // longer rows.
    return html`
      <div
        role="tablist"
        class="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button:first-of-type]:ms-auto [&>button:last-of-type]:me-auto border-b border-white/10 px-2 sm:px-4 lg:px-6 sm:gap-1 shrink-0"
      >
        ${this.tabs.map((tab) => {
          const active = this.activeTab === tab.key;
          return html`
            <button
              type="button"
              role="tab"
              data-key=${tab.key}
              aria-selected=${active}
              class="shrink-0 whitespace-nowrap min-h-10 px-2 py-3 text-[11px] leading-4 tracking-wide sm:px-4 sm:text-sm sm:leading-5 sm:tracking-wider font-bold uppercase transition-all relative cursor-pointer ${
                active ? "text-aquarius" : "text-white/40 hover:text-white/70"
              }"
              @click=${() => this.handleTabClick(tab.key)}
            >
              ${tab.label}
              ${
                active
                  ? html`<div
                      class="absolute bottom-0 left-0 right-0 h-0.5 bg-malibu-blue"
                    ></div>`
                  : ""
              }
            </button>
          `;
        })}
      </div>
    `;
  }

  /** Share scrolling and dismissal across pages, centered dialogs, and HUD panels. */
  render() {
    const shouldRender = this.isModalOpen || this.leaving || this.inline;
    if (!shouldRender) {
      return html``;
    }

    const backdropClass = this.inline
      ? "relative z-10 w-full h-full flex items-stretch bg-transparent"
      : this.sidePanel
        ? "pointer-events-none fixed inset-0 z-[9999] flex items-stretch justify-start overflow-hidden p-2 sm:p-4"
        : "fixed inset-0 z-[9999] bg-black/60 flex items-center justify-center overflow-hidden";

    const wrapperClass = this.inline
      ? "relative flex flex-col w-full h-full m-0 max-w-full max-h-none shadow-none"
      : this.sidePanel
        ? "pointer-events-auto relative flex flex-col w-full h-full max-w-[400px] min-w-0"
        : this.fitContent
          ? "relative flex flex-col w-[calc(100%-2rem)] max-h-[calc(100%-2rem)]"
          : `relative flex flex-col w-full h-full lg:w-[90%] lg:h-auto lg:min-w-[400px] lg:max-w-[900px] lg:m-8 lg:rounded-lg lg:max-h-[calc(100vh-4rem)] ${
              this.alwaysMaximized ? "h-auto" : ""
            }`;
    const wrapperStyle =
      !this.inline && this.maxWidth ? `max-width: ${this.maxWidth};` : "";

    const hasTabs = this.tabs.length > 0;
    // An inline page on a compact screen fills it edge to edge (see the `compact`
    // variant in styles.css), so it drops its frame there. Plain `compact:`,
    // not `in-[.page-open]:` as in MainLayout: this renders in a shadow root,
    // which body.page-open can't reach, and an inline modal only shows while
    // its page is open anyway.
    const sectionClass = this.sidePanel
      ? "graphics-panel-surface relative flex-1 min-h-0 flex flex-col text-white rounded-lg border overflow-hidden"
      : `relative flex-1 min-h-0 flex flex-col text-white bg-black/70 backdrop-blur-xl lg:rounded-2xl lg:border border-white/10 overflow-hidden ${
          this.inline ? "compact:rounded-none! compact:border-0!" : ""
        } ${this.fitContent ? "rounded-2xl border" : ""} ${
          // On compact screens body.page-open drops its bottom padding so the
          // page reaches the bottom of the screen; keep the content above the
          // home indicator.
          this.inline ? "compact:pb-[env(safe-area-inset-bottom)]" : ""
        }`;

    const dismissOnBackdrop = !this.inline && !this.sidePanel;

    return html`
      <aside
        class="${backdropClass} ${this.reduceMotion ? "reduce-motion" : ""}"
        ?inert=${this.leaving}
        @mousedown=${dismissOnBackdrop ? this.handleBackdropMouseDown : null}
        @mouseup=${dismissOnBackdrop ? this.handleBackdropMouseUp : null}
        @click=${dismissOnBackdrop ? this.handleBackdropClick : null}
      >
        <div
          @click=${(e: Event) => e.stopPropagation()}
          class="${wrapperClass}"
          style="${wrapperStyle}"
        >
          ${
            this.inline || this.hideCloseButton
              ? html``
              : html`<button
                  type="button"
                  aria-label=${translateText("common.close")}
                  class="sn-modal-x absolute top-3 right-3 z-10"
                  @click=${() => this.close()}
                >
                  <of-icon name="close" size="14"></of-icon>
                </button>`
          }
          ${
            !this.hideHeader && this.title
              ? html`<div
                  class="px-[1.4rem] py-[1rem] text-2xl font-bold text-white"
                >
                  ${this.title}
                </div>`
              : html``
          }
          <section class="${sectionClass}">
            <slot name="header"></slot>
            ${hasTabs ? this.renderTabs() : html``}
            <div
              data-modal-scroll
              tabindex="-1"
              @scroll=${this.handleScroll}
              @scrollend=${this.handleScrollEnd}
              class="flex-1 min-h-0 overflow-y-auto outline-none ${
                this.showScrollToTop ? "pb-16" : ""
              }"
            >
              <slot></slot>
            </div>
            ${
              this.showScrollToTop && this.showScrollTopButton
                ? html`<button
                    type="button"
                    aria-label=${translateText("common.scroll_to_top")}
                    class="sn-modal-up absolute bottom-4 ${
                      this.inline
                        ? "compact:bottom-[calc(1rem+env(safe-area-inset-bottom))]"
                        : ""
                    } right-4 z-20"
                    @click=${this.scrollToTop}
                  >
                    <of-icon name="chevron-up" class="h-5 w-5"></of-icon>
                  </button>`
                : html``
            }
          </section>
        </div>
      </aside>
    `;
  }
}
