import type { ReactiveController, ReactiveControllerHost } from "lit";

/** Who keeps each class on the page. */
const keepers = new Map<string, Set<PageClass>>();

/**
 * Keeps a class on the page while something in this panel shows, for the
 * other panels that make room for it. In a style sheet `body:has(…)` would say
 * it too, but then every node that comes or goes, anywhere, makes the browser
 * restyle the whole page: a fifth of the time of a small PC during a war.
 */
export class PageClass implements ReactiveController {
  constructor(
    host: ReactiveControllerHost,
    private readonly name: string,
    private readonly shows: () => boolean,
  ) {
    host.addController(this);
  }

  hostUpdated(): void {
    this.keep(this.shows());
  }

  hostDisconnected(): void {
    this.keep(false);
  }

  private keep(on: boolean): void {
    const { name } = this;
    const all = keepers.get(name) ?? new Set();
    keepers.set(name, all);
    if (all.has(this) === on) return;
    if (on) all.add(this);
    else all.delete(this);
    document.body.classList.toggle(name, all.size > 0);
  }
}
