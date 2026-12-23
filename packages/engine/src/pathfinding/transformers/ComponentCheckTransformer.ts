// Component check transformer - fail fast if src/dst in different components

import { PathFinder } from "../types";

/**
 * Wraps a PathFinder to fail fast when source and destination
 * are in different components (e.g., disconnected water bodies).
 *
 * Avoids running expensive pathfinding when no path exists.
 */
export class ComponentCheckTransformer<T> implements PathFinder<T> {
  /** The last list of sources asked for (see MiniMapTransformer). */
  private sources: T[] | null = null;
  private component = -1;
  private valid: T[] = [];

  constructor(
    private inner: PathFinder<T>,
    private getComponent: (t: T) => number,
  ) {}

  private sourcesIn(component: number, sources: T[]): T[] {
    if (sources !== this.sources || component !== this.component) {
      this.sources = sources;
      this.component = component;
      this.valid = sources.filter((f) => this.getComponent(f) === component);
    }
    return this.valid;
  }

  findPath(from: T | T[], to: T): T[] | null {
    const toComponent = this.getComponent(to);
    if (!Array.isArray(from)) {
      if (this.getComponent(from) !== toComponent) return null;
      return this.inner.findPath(from, to);
    }

    // Check all sources - at least one must match destination component
    const validSources = this.sourcesIn(toComponent, from);

    if (validSources.length === 0) {
      return null; // No source in same component as destination
    }

    // Delegate with only valid sources
    const delegateFrom =
      validSources.length === 1 ? validSources[0] : validSources;
    return this.inner.findPath(delegateFrom, to);
  }
}
