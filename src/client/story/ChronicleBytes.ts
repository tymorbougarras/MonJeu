/**
 * The chronicle inside a game's save. A save is the engine's own bytes (one
 * object, packages/engine/src/snapshot/README.md) and every way a game is
 * kept carries those: this browser's saves, the account's, a shared file, the
 * way back into a game with friends. So it goes in there, as one more key of
 * the object: the engine doesn't look at a key it doesn't know, an older
 * version of the game opens the save all the same, and going back to an
 * earlier save goes back to the chronicle of that time.
 */

const KEY = "chronicle";
const MARK = "SOVCHRN1";
/** SnapshotCodec.ts: an object, a string not seen before, bytes. */
const OBJECT = 0x0b;
const NEW_STRING = 0x08;
const TYPED_ARRAY = 0x0c;
const UINT8 = 0x01;
/** Far more than any game writes. */
const MOST = 16 * 1024 * 1024;

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function varUint(n: number): number[] {
  const out: number[] = [];
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
  return out;
}

/** `save` with the chronicle in it; the same bytes when there is none. */
export function withChronicle(
  save: Uint8Array,
  chronicle: Uint8Array | null,
): Uint8Array {
  // One key more must still be one byte: it is 18 today.
  if (chronicle === null || save[0] !== OBJECT || save[1] >= 0x7f) return save;
  if (chronicle.length > MOST || chronicleIn(save) !== null) return save;
  const payload = chronicle.length + 4 + MARK.length;
  const head = Uint8Array.from([
    NEW_STRING,
    KEY.length,
    ...ascii(KEY),
    TYPED_ARRAY,
    UINT8,
    ...varUint(payload),
  ]);
  const out = new Uint8Array(save.length + head.length + payload);
  out.set(save);
  out[1]++;
  let at = save.length;
  out.set(head, at);
  at += head.length;
  out.set(chronicle, at);
  at += chronicle.length;
  new DataView(out.buffer).setUint32(at, chronicle.length, true);
  out.set(ascii(MARK), at + 4);
  return out;
}

/** The chronicle in a save, not a copy; null when it has none. */
export function chronicleIn(save: Uint8Array): Uint8Array | null {
  const mark = save.length - MARK.length;
  if (mark < 4 || save[0] !== OBJECT) return null;
  for (let i = 0; i < MARK.length; i++) {
    if (save[mark + i] !== MARK.charCodeAt(i)) return null;
  }
  const length = new DataView(save.buffer, save.byteOffset).getUint32(
    mark - 4,
    true,
  );
  const from = mark - 4 - length;
  return from > 0 ? save.subarray(from, from + length) : null;
}
