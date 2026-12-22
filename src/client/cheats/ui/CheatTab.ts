import { LitElement } from "lit";
import { property } from "lit/decorators.js";
import type { CheatDesk } from "../CheatDesk";
import type { CheatTools } from "../CheatTools";
import type { TimeTravel } from "../TimeTravel";
import type { Picks } from "./Picks";

/**
 * One tab of the test panel. Only the one on screen exists; it is drawn again
 * whenever the desk has something new, and every `beat` ticks of the game for
 * the figures that live.
 */
export abstract class CheatTab extends LitElement {
  @property({ attribute: false }) desk!: CheatDesk;
  @property({ attribute: false }) tools!: CheatTools;
  @property({ attribute: false }) travel!: TimeTravel;
  @property({ attribute: false }) picks!: Picks;
  @property({ attribute: false }) keep!: (some: Partial<Picks>) => void;

  /** Ticks between two redraws while the game runs, 0 for none. */
  protected readonly beat: number = 0;
  private beats = 0;
  private offs: (() => void)[] = [];

  createRenderRoot() {
    return this;
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.offs = [this.desk.watch(() => this.requestUpdate())];
    if (this.beat > 0) {
      this.offs.push(
        this.desk.onTick(() => {
          if (++this.beats % this.beat === 0) this.onBeat();
        }),
      );
    }
  }

  disconnectedCallback(): void {
    for (const off of this.offs) off();
    this.offs = [];
    super.disconnectedCallback();
  }

  /** Known here at once: the console only hands them back at its next draw. */
  protected pick(some: Partial<Picks>): void {
    this.picks = { ...this.picks, ...some };
    this.keep(some);
  }

  protected onBeat(): void {
    this.requestUpdate();
  }
}
