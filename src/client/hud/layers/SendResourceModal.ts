import { renderTroops } from "@sovnation/engine-lib/Format";
import { within } from "@sovnation/engine-lib/Util";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  SendDonateGoldIntentEvent,
  SendDonateTroopsIntentEvent,
} from "../../Transport";
import { UIState } from "../../UIState";
import { translateText } from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { HUD_ICON_BUTTON } from "../HudModal";
import { refusalText } from "../Refusal";
import "../../components/OfIcon";

@customElement("send-resource-modal")
export class SendResourceModal extends LitElement {
  @property({ attribute: false }) eventBus: EventBus | null = null;

  @property({ type: Boolean }) open: boolean = false;
  @property({ type: String }) mode: "troops" | "gold" = "troops";

  @property({ type: Object }) total: number | bigint = 0;
  @property({ type: Object }) uiState: UIState | null = null; // to seed initial %
  @property({ attribute: false }) format: (n: number) => string = renderTroops;

  @property({ attribute: false }) myPlayer: PlayerView | null = null;
  @property({ attribute: false }) target: PlayerView | null = null;
  @property({ attribute: false }) gameView: GameView | null = null;

  @property({ type: String }) heading: string | null = null;

  @state() private sendAmount: number = 0;
  @state() private selectedPercent: number | null = null;

  private PRESETS = [10, 25, 50, 75, 100] as const;

  createRenderRoot() {
    return this;
  }

  connectedCallback() {
    super.connectedCallback();
    const initPct =
      this.uiState && typeof this.uiState.attackRatio === "number"
        ? Math.round(this.uiState.attackRatio * 100)
        : 100;
    this.selectedPercent = this.sanitizePercent(initPct);

    const basis = this.getPercentBasis();
    this.sendAmount = this.clampSend(
      Math.floor((basis * this.selectedPercent) / 100),
    );
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has("open") && this.open) {
      // If either side is dead, just close and do nothing
      if (!this.isSenderAlive() || !this.isTargetAlive()) {
        this.closeModal();
        return;
      }
      queueMicrotask(() =>
        (this.querySelector('[role="dialog"]') as HTMLElement | null)?.focus(),
      );
    }

    if (
      changed.has("total") ||
      changed.has("mode") ||
      changed.has("target") ||
      changed.has("gameView")
    ) {
      const basis = this.getPercentBasis();
      if (this.selectedPercent !== null) {
        const pct = this.sanitizePercent(this.selectedPercent);
        const raw = Math.floor((basis * pct) / 100);
        this.sendAmount = this.clampSend(raw);
      } else {
        this.sendAmount = this.clampSend(this.sendAmount);
      }
    }
  }

  private closeModal() {
    this.dispatchEvent(new CustomEvent("close"));
  }

  private confirm() {
    if (!this.isSenderAlive() || !this.isTargetAlive() || !this.eventBus) {
      return;
    }

    const myPlayer = this.myPlayer;
    const target = this.target;
    const amount = this.limitAmount(this.sendAmount);

    if (!myPlayer || !target || amount <= 0) return;

    if (this.mode === "troops") {
      const myTroops = Number(myPlayer.troops());
      if (amount > myTroops) return;
      this.eventBus.emit(new SendDonateTroopsIntentEvent(target, amount));
    } else {
      const myGold = Number(myPlayer.gold());
      if (amount > myGold) return;
      this.eventBus.emit(new SendDonateGoldIntentEvent(target, BigInt(amount)));
    }

    this.dispatchEvent(
      new CustomEvent("confirm", {
        detail: { amount, closePanel: true, success: true },
      }),
    );

    this.closeModal();
  }

  private handleKeydown = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      // This window only: the country's sheet under it stays.
      e.stopPropagation();
      this.closeModal();
    }
    // On a button, Enter is that button's: on Cancel it used to send.
    if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      this.confirm();
    }
  };

  private toNum(x: unknown): number {
    if (typeof x === "bigint") return Number(x);
    return Number(x ?? 0);
  }

  private getTotalNumber(): number {
    const base = this.toNum(this.total);
    return this.isSenderAlive() ? base : 0;
  }

  private sanitizePercent(p: number) {
    return within(p, 0, 100);
  }

  /** Internal capacity only for troops; gold is unlimited. */
  private getCapacityLeft(): number | null {
    if (!this.isTargetAlive()) return 0;
    if (this.mode !== "troops") return null;
    if (!this.gameView || !this.target) return null;
    const current = this.toNum(this.target.troops());
    const max = this.toNum(this.gameView.config().maxTroops(this.target));
    return Math.max(0, max - current);
  }

  private getPercentBasis(): number {
    return this.getTotalNumber();
  }

  private limitAmount(proposed: number): number {
    const cap = this.getCapacityLeft();
    const total = this.getTotalNumber();
    const hardMax = cap === null ? total : Math.min(total, cap);
    return within(proposed, 0, hardMax);
  }

  private clampSend(n: number) {
    const total = this.getTotalNumber();
    const byTotal = within(n, 0, total);
    return this.limitAmount(byTotal);
  }

  private percentOfBasis(n: number): number {
    const basis = this.getPercentBasis();
    return basis ? Math.round((n / basis) * 100) : 0;
  }

  private keepAfter(allowed: number): number {
    const total = this.getTotalNumber();
    return Math.max(0, total - allowed);
  }

  private getMinKeepRatio(): number {
    return this.mode === "troops" ? 0.3 : 0;
  }

  private isTargetAlive(): boolean {
    return this.target?.isAlive() ?? false;
  }

  private isSenderAlive(): boolean {
    return this.myPlayer?.isAlive() ?? false;
  }

  private i18n = {
    title: (name: string) =>
      this.mode === "troops"
        ? translateText("send_troops_modal.title_with_name", { name })
        : translateText("send_gold_modal.title_with_name", { name }),

    availableChip: () => translateText("common.available"),

    availableTooltip: () =>
      this.mode === "troops"
        ? translateText("send_troops_modal.available_tooltip")
        : translateText("send_gold_modal.available_tooltip"),

    max: () => translateText("common.preset_max"),

    ariaSlider: () =>
      this.mode === "troops"
        ? translateText("send_troops_modal.aria_slider")
        : translateText("send_gold_modal.aria_slider"),

    summarySend: () => translateText("common.send"),
    summaryKeep: () => translateText("common.summary_keep"),

    closeLabel: () => translateText("common.close"),
    cancel: () => translateText("common.cancel"),
    send: () => translateText("common.send"),

    cap: () => translateText("common.cap_label"),
    capTooltip: () => translateText("common.cap_tooltip"),

    // Troops and gold share one tooltip format: the amount is already
    // rendered with its own unit before it reaches here.
    sliderTooltip: (percent: number, amountStr: string) =>
      translateText("common.slider_tooltip", {
        percent,
        amount: amountStr,
      }),

    capacityNote: (amountStr: string) =>
      translateText("send_troops_modal.capacity_note", { amount: amountStr }),

    targetDeadTitle: () => translateText("common.target_dead"),
    targetDeadNote: () => translateText("common.target_dead_note"),
  };

  private renderHeader() {
    const name = this.target?.name?.() ?? "";
    return html`
      <div class="sov-gift-head">
        <span class="sov-gift-mark" aria-hidden="true">
          <of-icon
            name=${this.mode === "troops" ? "troops" : "gold"}
            size="20"
          ></of-icon>
        </span>
        <h2 id="send-title" class="da-title">
          ${this.heading ?? this.i18n.title(name)}
        </h2>
        <button
          type="button"
          @click=${() => this.closeModal()}
          class=${HUD_ICON_BUTTON}
          aria-label=${this.i18n.closeLabel()}
          title=${this.i18n.closeLabel()}
        >
          <of-icon name="close" size="16"></of-icon>
        </button>
      </div>
    `;
  }

  /** The sum, as large as it matters, and out of how much. */
  private renderSum(allowed: number, percent: number) {
    return html`
      <div class="sov-gift-sum">
        <b class="da-num" data-gift-amount>${this.format(allowed)}</b>
        ${percent > 0 ? html`<span class="da-num">${percent}%</span>` : nothing}
        <small title=${this.i18n.availableTooltip()}
          >${this.i18n.availableChip()}
          <span class="da-num">${this.format(this.getTotalNumber())}</span>
        </small>
      </div>
    `;
  }

  private renderPresets(percentNow: number) {
    const basis = this.getTotalNumber();
    const dead = !this.isSenderAlive() || !this.isTargetAlive();

    return html`
      <div class="sov-gift-presets">
        ${this.PRESETS.map((p) => {
          const pct = this.sanitizePercent(p);
          const active = (this.selectedPercent ?? percentNow) === pct;
          const label = pct === 100 ? this.i18n.max() : `${pct}%`;
          return html`
            <button
              type="button"
              ?disabled=${dead}
              class="sov-gift-preset"
              @click=${() => {
                if (dead) return;
                this.selectedPercent = pct;
                const raw = Math.floor((basis * pct) / 100);
                this.sendAmount = this.clampSend(raw);
              }}
              aria-pressed=${active}
              title="${pct}%"
            >
              ${label}
            </button>
          `;
        })}
      </div>
    `;
  }

  private renderSlider(percentNow: number) {
    const basis = this.getTotalNumber();
    const cap = this.getCapacityLeft();
    const hardMax = cap === null ? basis : Math.min(basis, cap);
    const dead = !this.isSenderAlive() || !this.isTargetAlive();
    const disabled = basis <= 0 || dead;
    // Where the ally's room ends, when it is less than what is there to send.
    const room = hardMax < basis ? hardMax / basis : null;

    return html`
      <div
        class="sov-gift-slider"
        style="--at:${basis > 0 ? within(this.sendAmount / basis, 0, 1) : 0}"
      >
        <input
          type="range"
          min="0"
          .max=${String(basis)}
          .value=${live(String(this.sendAmount))}
          ?disabled=${disabled}
          @input=${(e: Event) => {
            if (dead) return;
            const raw = Number((e.target as HTMLInputElement).value);
            const pctRaw = basis ? Math.round((raw / basis) * 100) : 0;
            this.selectedPercent = this.sanitizePercent(pctRaw);
            this.sendAmount = this.clampSend(Math.min(raw, hardMax));
            // Past the ally's room the thumb comes back to it.
            this.requestUpdate();
          }}
          aria-label=${this.i18n.ariaSlider()}
          aria-valuemin="0"
          aria-valuemax=${hardMax}
          aria-valuetext=${this.i18n.sliderTooltip(
            percentNow,
            this.format(this.sendAmount),
          )}
        />
        ${
          room === null || dead
            ? nothing
            : html`<span
                class="sov-gift-room"
                style="--at:${room}"
                title=${this.i18n.capTooltip()}
                ><i></i>${this.i18n.cap()}</span
              >`
        }
      </div>
    `;
  }

  /** Why less goes than what was asked: the ally's army has only so much
   * room, or none. */
  private renderCapacityNote() {
    const cap = this.getCapacityLeft();
    if (cap === null || !this.isTargetAlive()) return nothing;
    const asked = Math.floor(
      (this.getPercentBasis() * (this.selectedPercent ?? 0)) / 100,
    );
    if (asked <= cap) return nothing;
    return html`<p class="sov-gift-note">
      <of-icon name="warning" size="13"></of-icon>
      <span
        >${
          cap <= 0
            ? refusalText({ key: "army_full" })
            : this.i18n.capacityNote(this.format(cap))
        }</span
      >
    </p>`;
  }

  private renderSummary(allowed: number) {
    const total = this.getTotalNumber();
    const keep = this.keepAfter(allowed);
    const belowMinKeep =
      this.getMinKeepRatio() > 0 &&
      keep < Math.floor(total * this.getMinKeepRatio());

    return html`
      <div class="sov-gift-keep" ?data-low=${belowMinKeep}>
        <span>${this.i18n.summaryKeep()}</span>
        <b class="da-num">${this.format(keep)}</b>
      </div>
    `;
  }

  private renderActions() {
    const total = this.getTotalNumber();
    const dead = !this.isSenderAlive() || !this.isTargetAlive();
    const disabled = total <= 0 || this.clampSend(this.sendAmount) <= 0 || dead;
    return html`
      <div class="sov-gift-actions">
        <button
          type="button"
          class="da-btn"
          data-gift-cancel
          @click=${() => this.closeModal()}
        >
          ${this.i18n.cancel()}
        </button>
        <button
          type="button"
          class="da-btn is-pri"
          data-gift-send
          ?disabled=${disabled}
          @click=${() => this.confirm()}
        >
          ${this.i18n.send()}
        </button>
      </div>
    `;
  }

  private renderDeadNote() {
    return html`
      <p class="sov-gift-note">
        <of-icon name="warning" size="13"></of-icon>
        <span
          ><b>${this.i18n.targetDeadTitle()}.</b>
          ${this.i18n.targetDeadNote()}</span
        >
      </p>
    `;
  }

  render() {
    if (!this.open) return html``;

    const percent = this.percentOfBasis(this.sendAmount);
    const allowed = this.limitAmount(this.sendAmount);

    return html`
      <div class="sov-sub">
        <div class="sov-sub-veil" @click=${() => this.closeModal()}></div>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="send-title"
          class="hud-modal sov-sub-card sov-gift"
          data-mode=${this.mode}
          tabindex="0"
          @keydown=${this.handleKeydown}
          @click=${(e: MouseEvent) => e.stopPropagation()}
        >
          ${this.renderHeader()} ${this.renderSum(allowed, percent)}
          ${this.isTargetAlive() ? nothing : this.renderDeadNote()}
          ${this.renderPresets(percent)} ${this.renderSlider(percent)}
          ${this.renderCapacityNote()} ${this.renderSummary(allowed)}
          ${this.renderActions()}
        </div>
      </div>
    `;
  }
}
