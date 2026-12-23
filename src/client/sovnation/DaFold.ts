import type { ReactiveControllerHost } from "lit";
import { drawerCue } from "../sound/DeskSounds";
import { prefersReducedMotion } from "../utilities/ReducedMotion";
import { currentDa, daLeave, type Da, type DaMotion } from "./Da";

/**
 * How what a button unfolded goes back under it, in each art direction: glass
 * drawn up, a sheet slid back into its folder, a screen wiped off from the
 * bottom. The way in is CSS (.da-fold, styles/da/menus-details.css).
 */
const FOLD: Record<Da, DaMotion> = {
  atlas: {
    keyframes: [
      { opacity: 1, transform: "none" },
      { opacity: 0, transform: "translateY(-12px) scale(0.985)" },
    ],
    options: { duration: 170, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
  },
  dossier: {
    keyframes: [
      { transform: "none", clipPath: "inset(-20px)" },
      {
        transform: "translateY(-10px)",
        clipPath: "inset(-20px -20px 100% -20px)",
      },
    ],
    options: { duration: 200, easing: "cubic-bezier(0.5, 0, 0.75, 0)" },
  },
  crise: {
    keyframes: [
      { opacity: 1, clipPath: "inset(-20px)" },
      { opacity: 0.6, clipPath: "inset(-20px -20px 100% -20px)" },
    ],
    options: { duration: 160, easing: "steps(6)" },
  },
};

/**
 * A block a button unfolds in the page (advanced settings). `open` is what the
 * button says and changes at once; `shown` tells whether the block is drawn,
 * which it still is while it folds away.
 */
export class DaFold {
  open = false;
  shown = false;

  constructor(
    private readonly host: ReactiveControllerHost,
    private readonly block: () => Element | null,
  ) {}

  toggle(): void {
    drawerCue(this.open ? "close" : "open");
    if (this.open) void this.fold();
    else this.unfold();
  }

  /** Folded at once, with nothing to see: its page is closed. */
  reset(): void {
    this.open = false;
    this.shown = false;
    this.host.requestUpdate();
  }

  private unfold(): void {
    this.open = true;
    this.shown = true;
    // Opened again while it folded away: it stays.
    for (const motion of this.block()?.getAnimations?.() ?? []) motion.cancel();
    this.host.requestUpdate();
    // Under the last button of a page, what opens is out of sight. Its height
    // is known a frame later, when what it holds is drawn too; the button
    // stays in view above it (scroll-margin of .da-fold).
    void this.host.updateComplete.then(() =>
      requestAnimationFrame(() => {
        if (!this.open) return;
        this.block()?.scrollIntoView?.({
          block: "nearest",
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
      }),
    );
  }

  private async fold(): Promise<void> {
    this.open = false;
    const block = this.block() as HTMLElement | null;
    if (daLeave() !== null && typeof block?.animate === "function") {
      this.host.requestUpdate();
      const { keyframes, options } = FOLD[currentDa()];
      const going = block.animate(keyframes, { ...options, fill: "forwards" });
      await Promise.resolve(going.finished).catch(() => {});
      if (this.open) return;
    }
    this.shown = false;
    this.host.requestUpdate();
  }
}
