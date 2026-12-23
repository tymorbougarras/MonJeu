/**
 * What the drawing of a game remembers of it, inside the game's save: its
 * chronicle, and what war has done to its houses. A save is the engine's own
 * bytes (one object, packages/engine/src/snapshot/README.md) and every way a
 * game is kept carries those: this browser's saves, the account's, a shared
 * file, the way back into a game with friends. So each goes in there, as one
 * more key of the object: the engine doesn't look at a key it doesn't know, an
 * older version of the game opens the save all the same, and going back to an
 * earlier save goes back to the chronicle of that time.
 *
 * They are found from the end of the save: the chronicle is always the last,
 * for older versions look for it there.
 */

/** A key of the object, and what its bytes end with. */
interface Chapter {
  readonly key: string;
  readonly mark: string;
}

const CHRONICLE: Chapter = { key: "chronicle", mark: "SOVCHRN1" };
const RAVAGES: Chapter = { key: "ravages", mark: "SOVRAVG1" };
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

/** What comes before that many bytes of it. */
const headOf = ({ key, mark }: Chapter, length: number): Uint8Array =>
  Uint8Array.from([
    NEW_STRING,
    key.length,
    ...ascii(key),
    TYPED_ARRAY,
    UINT8,
    ...varUint(length + 4 + mark.length),
  ]);

function withChapter(
  save: Uint8Array,
  chapter: Chapter,
  bytes: Uint8Array | null,
): Uint8Array {
  // One key more must still be one byte: it is 18 today.
  if (bytes === null || save[0] !== OBJECT || save[1] >= 0x7f) return save;
  if (bytes.length > MOST) return save;
  const head = headOf(chapter, bytes.length);
  const out = new Uint8Array(
    save.length + head.length + bytes.length + 4 + chapter.mark.length,
  );
  out.set(save);
  out[1]++;
  let at = save.length;
  out.set(head, at);
  at += head.length;
  out.set(bytes, at);
  at += bytes.length;
  new DataView(out.buffer).setUint32(at, bytes.length, true);
  out.set(ascii(chapter.mark), at + 4);
  return out;
}

/** The bytes of a chapter that ends at `end`, not a copy, or null. */
function chapterIn(
  save: Uint8Array,
  { mark }: Chapter,
  end = save.length,
): Uint8Array | null {
  const at = end - mark.length;
  if (at < 4 || save[0] !== OBJECT) return null;
  for (let i = 0; i < mark.length; i++) {
    if (save[at + i] !== mark.charCodeAt(i)) return null;
  }
  const length = new DataView(save.buffer, save.byteOffset).getUint32(
    at - 4,
    true,
  );
  const from = at - 4 - length;
  return from > 0 ? save.subarray(from, from + length) : null;
}

/** `save` with the chronicle in it; the same bytes when there is none. */
export function withChronicle(
  save: Uint8Array,
  chronicle: Uint8Array | null,
): Uint8Array {
  if (chronicleIn(save) !== null) return save;
  return withChapter(save, CHRONICLE, chronicle);
}

/** The chronicle in a save, not a copy; null when it has none. */
export function chronicleIn(save: Uint8Array): Uint8Array | null {
  return chapterIn(save, CHRONICLE);
}

/** `save` with what war has done in it, before there is a chronicle in it. */
export function withRavages(
  save: Uint8Array,
  ravages: Uint8Array | null,
): Uint8Array {
  if (chronicleIn(save) !== null || ravagesIn(save) !== null) return save;
  return withChapter(save, RAVAGES, ravages);
}

/** What war has done, in a save, not a copy; null when it has none. */
export function ravagesIn(save: Uint8Array): Uint8Array | null {
  const told = chronicleIn(save);
  if (told === null) return chapterIn(save, RAVAGES);
  const from = told.byteOffset - save.byteOffset;
  return chapterIn(save, RAVAGES, from - headOf(CHRONICLE, told.length).length);
}
