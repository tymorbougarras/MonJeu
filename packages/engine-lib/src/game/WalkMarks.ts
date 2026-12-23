/** The number after the last walk's, when every mark is wiped. */
const FULL = 0xffff;

/**
 * Which tiles a walk over the map has been to: those that bear its number in
 * `seen`. One set serves every walk of a map, one walk at a time: the next
 * one's number makes strangers of all the marks at no cost.
 *
 * The numbers start again at 1 after 65,534 walks. Code that goes on with a
 * walk after others began must take a new number once `walk` is below its own.
 */
export class WalkMarks {
  readonly seen: Uint16Array;
  /** The latest walk's number. Only next() moves it. */
  walk = 0;

  constructor(tiles: number) {
    this.seen = new Uint16Array(tiles);
  }

  /** Begins a walk: no tile bears the number it returns. */
  next(): number {
    this.walk++;
    if (this.walk === FULL) {
      this.seen.fill(0);
      this.walk = 1;
    }
    return this.walk;
  }
}
