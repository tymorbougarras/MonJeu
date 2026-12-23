import type { ReactiveControllerHost } from "lit";

/**
 * "Done", said for a moment by the button that did it: for a click whose
 * result can't be seen (a copy, sliders already at their defaults).
 */
export class DoneMark {
  on = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController({ hostDisconnected: () => clearTimeout(this.timer) });
  }

  show(ms = 1600): void {
    clearTimeout(this.timer);
    this.on = true;
    this.host.requestUpdate();
    this.timer = setTimeout(() => {
      this.on = false;
      this.host.requestUpdate();
    }, ms);
  }
}
