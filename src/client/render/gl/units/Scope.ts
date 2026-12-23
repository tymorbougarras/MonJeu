/**
 * The part of the map that what moves is worked out for: what one sees, and
 * some way around it, so that nothing comes into view half ready. Late in a
 * game a thousand things move, and most of them where nobody looks.
 */

export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** Tiles around the view, at the least, and as a share of it. */
const AROUND = 40;
const SHARE = 0.35;

export class Scope {
  /** All of the map, until someone looks at it. */
  private at: Rect = {
    minX: -Infinity,
    minY: -Infinity,
    maxX: Infinity,
    maxY: Infinity,
  };

  /** Goes round that view. */
  around({ minX, minY, maxX, maxY }: Rect): void {
    const x = Math.max(AROUND, (maxX - minX) * SHARE);
    const y = Math.max(AROUND, (maxY - minY) * SHARE);
    this.at = {
      ...{ minX: minX - x, minY: minY - y },
      ...{ maxX: maxX + x, maxY: maxY + y },
    };
  }

  /** Whether all of that view is in it. */
  covers(view: Rect): boolean {
    const { minX, minY, maxX, maxY } = this.at;
    return (
      view.minX >= minX &&
      view.minY >= minY &&
      view.maxX <= maxX &&
      view.maxY <= maxY
    );
  }

  /** `more`: tiles beyond its edge that count too. */
  has(x: number, y: number, more = 0): boolean {
    const { minX, minY, maxX, maxY } = this.at;
    return (
      x > minX - more && x < maxX + more && y > minY - more && y < maxY + more
    );
  }
}
