import {
  decodeSnapshotValue,
  encodeSnapshotValue,
} from "@sovnation/engine/snapshot/SnapshotCodec";

describe("snapshot codec", () => {
  test("round-trips every supported value kind", () => {
    const value = {
      u: 0,
      big: 2 ** 53 - 1,
      neg: -12345,
      f: 0.1,
      inf: Infinity,
      ninf: -Infinity,
      nan: NaN,
      negZero: -0,
      b: 123456789012345678901234567890n,
      nb: -5n,
      s: "héllo",
      again: "héllo",
      t: true,
      n: null,
      un: undefined,
      arr: [1, "a", [2, { x: 3 }]],
      tiles: new Uint32Array([1, 2, 4_000_000_000]),
      bytes: new Uint8Array([0, 255]),
      f32: new Float32Array([0.5, Infinity]),
      nested: { a: { b: { c: [] } } },
    };
    const back = decodeSnapshotValue(encodeSnapshotValue(value)) as Record<
      string,
      unknown
    >;
    expect(back).toEqual(value);
    expect(Object.is(back.negZero, -0)).toBe(true);
    expect(Object.keys(back)).toEqual(Object.keys(value));
    expect("un" in back).toBe(true);
  });

  test("delta-encodes tile lists, including jumps in both directions", () => {
    const tiles = new Uint32Array([0xffffffff, 0, 5, 4, 3, 1_000_000, 7]);
    const back = decodeSnapshotValue(encodeSnapshotValue(tiles));
    expect(back).toBeInstanceOf(Uint32Array);
    expect(back).toEqual(tiles);
    // A spatially coherent run costs about one byte per tile.
    const run = Uint32Array.from({ length: 1000 }, (_, i) => 50_000 + i);
    expect(encodeSnapshotValue(run).length).toBeLessThan(1100);
  });

  test("interns repeated strings", () => {
    const many = encodeSnapshotValue(
      Array.from({ length: 100 }, () => ({ someLongFieldName: 1 })),
    );
    // Written inline, the key alone would be 17+ bytes per element.
    expect(many.length).toBeLessThan(100 * 8);
  });

  test("is deterministic", () => {
    const v = { a: [1, 2n, "x"], b: new Uint16Array([7]) };
    expect(encodeSnapshotValue(v)).toEqual(encodeSnapshotValue(v));
  });

  test("rejects class instances", () => {
    expect(() => encodeSnapshotValue({ m: new Map() })).toThrow(/plain/);
    expect(() => encodeSnapshotValue({ s: new Set() })).toThrow(/plain/);
  });

  test("rejects a __proto__ key", () => {
    const bytes = encodeSnapshotValue(JSON.parse('{"__proto__": {"x": 1}}'));
    expect(() => decodeSnapshotValue(bytes)).toThrow(/__proto__/);
  });

  test("rejects unknown typed array kinds", () => {
    // Tag.TypedArray, kind 8, zero length.
    expect(() => decodeSnapshotValue(new Uint8Array([12, 8, 0]))).toThrow(
      /typed array kind/,
    );
  });

  test("rejects trailing bytes and bad tags", () => {
    const bytes = encodeSnapshotValue(1);
    expect(() => decodeSnapshotValue(new Uint8Array([...bytes, 0]))).toThrow();
    expect(() => decodeSnapshotValue(new Uint8Array([99]))).toThrow();
  });

  test("rejects truncated array and object counts", () => {
    expect(() =>
      decodeSnapshotValue(new Uint8Array([10, 0xff, 0xff, 0xff, 0xff, 0x0f])),
    ).toThrow(/truncated array/);
    expect(() => decodeSnapshotValue(new Uint8Array([11, 1, 8, 0]))).toThrow(
      /truncated object/,
    );
  });

  // Saves are kept by players: what is written must stay, byte for byte, what
  // the first version of this codec wrote.
  test("writes the same bytes as ever", () => {
    const value = {
      a: 1,
      bc: [300, -1, -200, 0.5, true, null, undefined],
      é: "é",
      t: new Uint32Array([5, 4, 200, 20000, 3000000, 0]),
      wide: new Uint32Array([0, 0xffffffff]),
      o: { a: "bc" },
      u: new Uint16Array([1, 515]),
      n: 2 ** 40,
      b: -5n,
    };
    const hex = Array.from(encodeSnapshotValue(value), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    expect(hex).toBe(
      "0b090801610401080262630a0704ac02050005c70106000000000000e03f0301000802" +
        "c3a909020801740d060a018803b0b502c0e2eb02ff9aee020804776964650d0200fe" +
        "ffffff1f08016f0b01090009010801750c03040100030208016e0480808080802008" +
        "01620709",
    );
  });

  test("tile lists come back whatever the length of their steps", () => {
    const steps = [0, 1, 0x3f, 0x40, 0x41, 0x1fff, 0x2000, 0xfffff, 0x100000];
    steps.push(0x7ffffff, 0x8000000, 0x3fffffff);
    const values = steps.flatMap((step) => [0, step, step, 0]);
    const tiles = new Uint32Array(values);
    expect(decodeSnapshotValue(encodeSnapshotValue(tiles))).toEqual(tiles);
    // One value past 2^30 and the list is written the long way.
    for (const past of [0x40000000, 0x80000000, 0xffffffff]) {
      const wide = new Uint32Array([...values, past, ...values]);
      expect(decodeSnapshotValue(encodeSnapshotValue(wide))).toEqual(wide);
    }
  });

  test("whole numbers and strings of every length come back", () => {
    const numbers: number[] = [];
    for (let bits = 0; bits <= 53; bits++) {
      numbers.push(2 ** bits - 1, -(2 ** bits) + 1);
      if (bits < 53) numbers.push(2 ** bits, -(2 ** bits));
    }
    const strings = Array.from({ length: 200 }, (_, i) => "a".repeat(i));
    strings.push("é", "\u007f", "\u0080", `${"b".repeat(31)}é`, "🥺");
    const value = { numbers, strings, again: [...strings] };
    const back = decodeSnapshotValue(encodeSnapshotValue(value));
    expect(back).toEqual({ ...value, numbers: numbers.map((n) => n + 0) });
  });

  test("objects that begin alike keep their own fields", () => {
    const value = [
      { id: 1, x: 2 },
      { id: 1, y: 2 },
      { id: 1, x: 2, y: 3 },
      { id: 1, x: 2 },
      { x: 2, id: 1 },
      {},
      { id: { id: { id: 4, z: 1 }, z: 2 }, z: 3 },
      { id: 1, x: undefined },
    ];
    const back = decodeSnapshotValue(
      encodeSnapshotValue(value),
    ) as typeof value;
    expect(back).toEqual(value);
    expect(back.map((v) => Object.keys(v))).toEqual(
      value.map((v) => Object.keys(v)),
    );
    expect("x" in back[7]).toBe(true);
  });

  test("a value longer than the last one still fits", () => {
    encodeSnapshotValue(1);
    const long = {
      bytes: new Uint8Array(300_000).fill(7),
      tiles: Uint32Array.from({ length: 200_000 }, (_, i) => (i * 7919) % 1e6),
      many: Array.from({ length: 50_000 }, (_, i) => i),
    };
    expect(decodeSnapshotValue(encodeSnapshotValue(long))).toEqual(long);
    expect(decodeSnapshotValue(encodeSnapshotValue(1))).toBe(1);
  });

  test("says where a value it can't write sits", () => {
    expect(() =>
      encodeSnapshotValue({ a: [1, { b: new Map() }], c: 1 }),
    ).toThrow("$.a.1.b: snapshot data must be plain; got Map");
    expect(() => encodeSnapshotValue([() => 1])).toThrow(
      "$.0: cannot encode a function",
    );
  });
});
