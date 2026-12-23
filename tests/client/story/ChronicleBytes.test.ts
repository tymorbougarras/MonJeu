import { readSnapshotHeader } from "@sovnation/engine/snapshot/GameSnapshot";
import {
  decodeSnapshotValue,
  encodeSnapshotValue,
} from "@sovnation/engine/snapshot/SnapshotCodec";
import {
  chronicleIn,
  ravagesIn,
  withChronicle,
  withRavages,
} from "../../../src/client/story/ChronicleBytes";
import type { Chronicler } from "../../../src/client/story/Chronicler";
import {
  keepChronicler,
  keepRavages,
  withStory,
} from "../../../src/client/story/Recorder";
import type { GameView } from "../../../src/client/view/GameView";
import { setup } from "../../util/Setup";
import { diffGraphs, restoreTestGame, roundTrip } from "../../util/Snapshot";

const told = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256);

describe("the chronicle in a save", () => {
  it("is read back, byte for byte", () => {
    const save = encodeSnapshotValue({ format: 1, tick: 5, list: [1, "a"] });
    for (const bytes of [told, told.slice(0, 100), new Uint8Array(0)]) {
      const both = withChronicle(save, bytes);
      expect(chronicleIn(both)).toEqual(bytes);
    }
    expect(chronicleIn(save)).toBeNull();
    expect(withChronicle(save, null)).toBe(save);
  });

  it("is one more key for the engine's own reader", () => {
    const value = { format: 1, tick: 5, name: "chronicle", list: [1, "a"] };
    const both = withChronicle(encodeSnapshotValue(value), told);
    const { chronicle, ...rest } = decodeSnapshotValue(both) as Record<
      string,
      unknown
    >;
    expect(rest).toEqual(value);
    expect((chronicle as Uint8Array).length).toBeGreaterThan(told.length);
  });

  it("is not put twice, nor in what is not a save", () => {
    const save = encodeSnapshotValue({ tick: 5 });
    const both = withChronicle(save, told);
    expect(withChronicle(both, told)).toBe(both);
    const other = Uint8Array.of(1, 2, 3, 4);
    expect(withChronicle(other, told)).toBe(other);
    expect(chronicleIn(other)).toBeNull();
    expect(chronicleIn(new Uint8Array(0))).toBeNull();
  });

  it("comes with what war did, each where it is looked for", () => {
    const value = { format: 1, tick: 5, list: [1, "a"] };
    const save = encodeSnapshotValue(value);
    for (const harm of [told.slice(0, 9), told.slice(3, 40_000)]) {
      const one = withRavages(save, harm);
      expect(ravagesIn(one)).toEqual(harm);
      expect(chronicleIn(one)).toBeNull();
      const both = withChronicle(one, told);
      expect(ravagesIn(both)).toEqual(harm);
      // Where every version of the game looks for it.
      expect(chronicleIn(both)).toEqual(told);
      expect(decodeSnapshotValue(both)).toMatchObject(value);
      expect(withRavages(both, harm)).toBe(both);
      // A part of a larger buffer, as a file that was read.
      const large = new Uint8Array(both.length + 7);
      large.set(both, 5);
      const part = large.subarray(5, 5 + both.length);
      expect(ravagesIn(part)).toEqual(harm);
      expect(chronicleIn(part)).toEqual(told);
    }
    expect(ravagesIn(save)).toBeNull();
    expect(ravagesIn(withChronicle(save, told))).toBeNull();
    expect(withRavages(save, null)).toBe(save);
  });

  it("is written with every save of the game", () => {
    const game = {} as GameView;
    const save = encodeSnapshotValue({ tick: 5 });
    expect(withStory(game, save)).toBe(save);
    keepRavages(game, { write: () => told.slice(0, 20) });
    expect(ravagesIn(withStory(game, save))).toEqual(told.slice(0, 20));
    keepChronicler(game, { write: () => told } as unknown as Chronicler);
    const both = withStory(game, save);
    expect(ravagesIn(both)).toEqual(told.slice(0, 20));
    expect(chronicleIn(both)).toEqual(told);
  });

  it("changes nothing of the game that is restored", async () => {
    const game = await setup("plains");
    const { bytes } = await roundTrip(game, "plains");
    const both = withChronicle(withRavages(bytes, told.slice(9)), told);
    expect(readSnapshotHeader(both)).toEqual(readSnapshotHeader(bytes));
    const restored = await restoreTestGame(both, "plains");
    expect(diffGraphs(game, restored)).toEqual([]);
  });
});
