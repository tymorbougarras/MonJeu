import { ByteReader } from "@sovnation/zbin";

/**
 * Self-describing binary encoding for snapshot data.
 *
 * zbin is positional: a payload can only be read by the exact schema that
 * wrote it. Snapshots must stay readable across builds, so they need a format
 * that carries its own field names and types, letting an older record be
 * decoded as plain data and then migrated. This codec encodes plain values
 * (the shape JSON has, plus bigint, undefined, non-finite floats and typed
 * arrays) with a tag byte per value. Uint32Arrays, which are tile lists, are
 * delta-encoded. Strings, including object keys, are
 * interned: the first occurrence is written inline and later ones are a
 * varint back-reference, so repeated field names cost one or two bytes.
 *
 * Encoding is deterministic: equal values built in the same key order encode
 * to identical bytes, which the snapshot tests rely on.
 */

const enum Tag {
  Undefined = 0,
  Null = 1,
  False = 2,
  True = 3,
  Uint = 4,
  NegInt = 5,
  Float = 6,
  BigInt = 7,
  NewString = 8,
  StringRef = 9,
  Array = 10,
  Object = 11,
  TypedArray = 12,
  // Uint32Array as zigzag varint deltas. These are mostly tile lists in
  // conquest order, which is spatially coherent, so most deltas take one or
  // two bytes instead of four.
  DeltaU32 = 13,
}

type TypedArray =
  | Int8Array
  | Uint8Array
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array;

const TYPED_ARRAYS = [
  Int8Array,
  Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
] as const;

// Typed arrays are written as their raw bytes. Every platform the game runs
// on is little-endian; fail loudly rather than write unreadable snapshots.
if (new Uint8Array(new Uint16Array([1]).buffer)[0] !== 1) {
  throw new Error("snapshot codec requires a little-endian platform");
}

// Explicit mapping rather than indexing TYPED_ARRAYS with a stored value.
function typedArrayKind(kind: number): (typeof TYPED_ARRAYS)[number] {
  switch (kind) {
    case 0:
      return Int8Array;
    case 1:
      return Uint8Array;
    case 2:
      return Int16Array;
    case 3:
      return Uint16Array;
    case 4:
      return Int32Array;
    case 5:
      return Uint32Array;
    case 6:
      return Float32Array;
    case 7:
      return Float64Array;
    default:
      throw new SnapshotCodecError(`unknown typed array kind ${kind}`);
  }
}

export class SnapshotCodecError extends Error {
  override readonly name = "SnapshotCodecError";
}

const textEncoder = new TextEncoder();

/** The most bytes a tag and the number after it take. */
const TAGGED_BYTES = 9;

/** The longest string shortStr() writes: its length takes one byte. */
const SHORT = 32;

/** How long the last value came out, for the next one's buffer. */
let lastLength = 1 << 16;

// Growable writer. The varint, bigint and string layouts match zbin's
// ByteWriter so zbin's ByteReader decodes them; this one adds a bulk byte
// copy, which typed-array payloads (tile lists) need.
class SnapshotByteWriter {
  // A game's saves are about as long as each other: room for one more like
  // the last spares copying it all each time the buffer is full.
  private buf = new Uint8Array(lastLength + (lastLength >> 3));
  private view = new DataView(this.buf.buffer);
  private pos = 0;

  private grow(extra: number): void {
    let cap = this.buf.length * 2;
    while (cap < this.pos + extra) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf.subarray(0, this.pos));
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  private ensure(extra: number): void {
    if (this.pos + extra > this.buf.length) this.grow(extra);
  }

  u8(b: number): void {
    this.ensure(1);
    this.buf[this.pos++] = b;
  }

  /** A tag, then the whole number `n`, from 0 up. */
  tagged(tag: Tag, n: number): void {
    this.ensure(TAGGED_BYTES);
    const buf = this.buf;
    let pos = this.pos;
    buf[pos++] = tag;
    // Past 31 bits the bitwise operators would wrap.
    while (n > 0x7fffffff) {
      buf[pos++] = (n % 0x80) + 0x80;
      n = Math.floor(n / 0x80);
    }
    while (n >= 0x80) {
      buf[pos++] = (n & 0x7f) | 0x80;
      n >>>= 7;
    }
    buf[pos++] = n;
    this.pos = pos;
  }

  f64(n: number): void {
    this.ensure(8);
    this.view.setFloat64(this.pos, n, true);
    this.pos += 8;
  }

  // Zigzag LEB128, as zbin writes bigints.
  bigint(n: bigint): void {
    let u = n < 0n ? -2n * n - 1n : 2n * n;
    while (u >= 0x80n) {
      this.u8(Number(u & 0x7fn) | 0x80);
      u >>= 7n;
    }
    this.u8(Number(u));
  }

  /** Tile lists: zigzag varint deltas, the bulk of a snapshot. */
  deltas(v: Uint32Array): void {
    // A delta of two uint32 takes 33 bits zigzagged: 5 bytes at most.
    this.ensure(v.length * 5);
    const end = tileDeltas(v, this.buf, this.pos);
    this.pos = end !== null ? end : wideDeltas(v, this.buf, this.pos);
  }

  /** A tag, then a string as zbin's str() writes it. */
  str(tag: Tag, s: string): void {
    if (s.length > SHORT || !this.shortStr(tag, s)) {
      const bytes = textEncoder.encode(s);
      this.tagged(tag, bytes.length);
      this.bytes(bytes);
    }
  }

  /**
   * Most strings are short names in plain letters, for which the encoder is
   * a long way round. Says whether this one was, and is written.
   */
  private shortStr(tag: Tag, s: string): boolean {
    this.ensure(2 + SHORT);
    const { buf, pos } = this;
    buf[pos] = tag;
    buf[pos + 1] = s.length;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (c >= 0x80) return false;
      buf[pos + 2 + i] = c;
    }
    this.pos = pos + 2 + s.length;
    return true;
  }

  bytes(b: Uint8Array): void {
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }

  finish(): Uint8Array {
    lastLength = Math.max(this.pos, 1 << 16);
    return this.buf.slice(0, this.pos);
  }
}

/**
 * Writes the deltas of values under 2^30, as every tile is, and says where
 * they end; null for others, to write again. All in 32-bit arithmetic, and
 * without a branch, since which take one byte and which two is a coin toss a
 * processor loses. Each writes five bytes, then counts those it needs.
 */
function tileDeltas(
  v: Uint32Array,
  buf: Uint8Array,
  pos: number,
): number | null {
  let prev = 0;
  let all = 0;
  for (let i = 0; i < v.length; i++) {
    const cur = v[i] | 0;
    all |= cur;
    const d = (cur - prev) | 0;
    prev = cur;
    const n = (d << 1) ^ (d >> 31);
    // 1 where the number goes on in a second byte, a third…
    const second = (0x7f - n) >>> 31;
    const third = (0x3fff - n) >>> 31;
    const fourth = (0x1fffff - n) >>> 31;
    const fifth = (0xfffffff - n) >>> 31;
    buf[pos] = (n & 0x7f) | (second << 7);
    buf[pos + 1] = ((n >> 7) & 0x7f) | (third << 7);
    buf[pos + 2] = ((n >> 14) & 0x7f) | (fourth << 7);
    buf[pos + 3] = ((n >> 21) & 0x7f) | (fifth << 7);
    buf[pos + 4] = n >> 28;
    pos += 1 + second + third + fourth + fifth;
  }
  return all >>> 30 === 0 ? pos : null;
}

function wideDeltas(v: Uint32Array, buf: Uint8Array, pos: number): number {
  let prev = 0;
  for (let i = 0; i < v.length; i++) {
    const cur = v[i];
    const d = cur - prev;
    prev = cur;
    let n = d < 0 ? -2 * d - 1 : 2 * d;
    while (n >= 0x80) {
      buf[pos++] = (n % 0x80) + 0x80;
      n = Math.floor(n / 0x80);
    }
    buf[pos++] = n;
  }
  return pos;
}

function isPlain(v: object): boolean {
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

export function encodeSnapshotValue(value: unknown): Uint8Array {
  const w = new SnapshotByteWriter();
  const strings = new Map<string, number>();
  // The fields an object had, by the first one, with their numbers in
  // `strings`. Objects of a kind follow each other: looking every name up
  // again would cost more than writing them.
  const known = new Map<string, { keys: string[]; refs: number[] }>();

  const writeString = (s: string): number => {
    const idx = strings.get(s);
    if (idx !== undefined) {
      w.tagged(Tag.StringRef, idx);
      return idx;
    }
    w.str(Tag.NewString, s);
    strings.set(s, strings.size);
    return strings.size - 1;
  };

  const writeObject = (v: object): void => {
    const keys = Object.keys(v);
    const values = Object.values(v);
    const n = keys.length;
    w.tagged(Tag.Object, n);
    if (n === 0) return;
    const seen = known.get(keys[0]);
    if (seen !== undefined && sameKeys(seen.keys, keys)) {
      for (let i = 0; i < n; i++) {
        w.tagged(Tag.StringRef, seen.refs[i]);
        write(values[i]);
      }
      return;
    }
    const refs: number[] = [];
    for (let i = 0; i < n; i++) {
      refs.push(writeString(keys[i]));
      write(values[i]);
    }
    known.set(keys[0], { keys, refs });
  };

  const write = (v: unknown): void => {
    switch (typeof v) {
      case "undefined":
        w.u8(Tag.Undefined);
        return;
      case "boolean":
        w.u8(v ? Tag.True : Tag.False);
        return;
      case "number":
        if (Number.isSafeInteger(v) && !Object.is(v, -0)) {
          if (v >= 0) w.tagged(Tag.Uint, v);
          else w.tagged(Tag.NegInt, -v - 1);
        } else {
          w.u8(Tag.Float);
          w.f64(v);
        }
        return;
      case "bigint":
        w.u8(Tag.BigInt);
        w.bigint(v);
        return;
      case "string":
        writeString(v);
        return;
      case "object": {
        if (v === null) {
          w.u8(Tag.Null);
          return;
        }
        if (Array.isArray(v)) {
          w.tagged(Tag.Array, v.length);
          for (let i = 0; i < v.length; i++) write(v[i]);
          return;
        }
        if (isPlain(v)) {
          writeObject(v);
          return;
        }
        if (v instanceof Uint32Array) {
          w.tagged(Tag.DeltaU32, v.length);
          w.deltas(v);
          return;
        }
        if (ArrayBuffer.isView(v)) {
          const kind = TYPED_ARRAYS.findIndex(
            (C) => (v as TypedArray).constructor === C,
          );
          if (kind === -1) {
            throw new SnapshotCodecError(
              `${whereIs(value, v)}: unsupported binary view ${v.constructor.name}`,
            );
          }
          w.u8(Tag.TypedArray);
          w.tagged(kind, v.byteLength);
          w.bytes(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
          return;
        }
        throw new SnapshotCodecError(
          `${whereIs(value, v)}: snapshot data must be plain; got ${Object.getPrototypeOf(v)?.constructor?.name ?? "unknown"}`,
        );
      }
      default:
        throw new SnapshotCodecError(
          `${whereIs(value, v)}: cannot encode a ${typeof v}`,
        );
    }
  };

  write(value);
  return w.finish();
}

/** The same names in the same order. */
function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The way from `root` to `lost`, for an error: worked out only then. */
function whereIs(root: unknown, lost: unknown): string {
  const look = (v: unknown, path: string): string | null => {
    if (v === lost) return path;
    if (typeof v !== "object" || v === null) return null;
    if (!Array.isArray(v) && !isPlain(v)) return null;
    for (const [k, inner] of Object.entries(v)) {
      const found = look(inner, `${path}.${k}`);
      if (found !== null) return found;
    }
    return null;
  };
  return look(root, "$") ?? "$";
}

export function decodeSnapshotValue(bytes: Uint8Array): unknown {
  const r = new ByteReader(bytes);
  const strings: string[] = [];

  const readString = (tag: number): string => {
    if (tag === Tag.NewString) {
      const s = r.str();
      strings.push(s);
      return s;
    }
    if (tag === Tag.StringRef) {
      const idx = r.uint();
      if (idx >= strings.length) {
        throw new SnapshotCodecError(`unknown string reference ${idx}`);
      }
      return strings[idx];
    }
    throw new SnapshotCodecError(`expected a string, got tag ${tag}`);
  };

  const read = (): unknown => {
    const tag = r.u8();
    switch (tag) {
      case Tag.Undefined:
        return undefined;
      case Tag.Null:
        return null;
      case Tag.False:
        return false;
      case Tag.True:
        return true;
      case Tag.Uint:
        return r.uint();
      case Tag.NegInt:
        return -r.uint() - 1;
      case Tag.Float:
        return r.f64();
      case Tag.BigInt:
        return r.bigint();
      case Tag.NewString:
      case Tag.StringRef:
        return readString(tag);
      case Tag.Array: {
        const n = r.uint();
        if (n > r.remaining) {
          throw new SnapshotCodecError("truncated array");
        }
        const out = new Array(n);
        for (let i = 0; i < n; i++) out[i] = read();
        return out;
      }
      case Tag.Object: {
        const n = r.uint();
        if (n > r.remaining / 3) {
          throw new SnapshotCodecError("truncated object");
        }
        const out: Record<string, unknown> = {};
        for (let i = 0; i < n; i++) {
          const k = readString(r.u8());
          // Snapshots can be hand-edited or corrupt: a "__proto__" key would
          // replace the object's prototype instead of adding a field.
          if (k === "__proto__") {
            throw new SnapshotCodecError("invalid object key __proto__");
          }
          out[k] = read();
        }
        return out;
      }
      case Tag.DeltaU32: {
        const n = r.uint();
        if (n > r.remaining) {
          throw new SnapshotCodecError("truncated tile list");
        }
        const out = new Uint32Array(n);
        let prev = 0;
        for (let i = 0; i < n; i++) {
          const z = r.uint();
          const v = prev + (z % 2 === 0 ? z / 2 : -(z + 1) / 2);
          if (v < 0 || v > 0xffffffff) {
            throw new SnapshotCodecError("tile list value out of range");
          }
          out[i] = v;
          prev = v;
        }
        return out;
      }
      case Tag.TypedArray: {
        const C = typedArrayKind(r.u8());
        const byteLength = r.uint();
        if (byteLength % C.BYTES_PER_ELEMENT !== 0) {
          throw new SnapshotCodecError(`misaligned ${C.name} payload`);
        }
        // Copy so the result is aligned and does not pin the input buffer.
        const copy = r.readBytes(byteLength).slice();
        return new C(copy.buffer, 0, byteLength / C.BYTES_PER_ELEMENT);
      }
      default:
        throw new SnapshotCodecError(`unknown tag ${tag}`);
    }
  };

  const value = read();
  r.expectEnd();
  return value;
}
