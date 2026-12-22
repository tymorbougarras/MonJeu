import { readSnapshotHeader } from "@sovnation/engine/snapshot/GameSnapshot";
import {
  decodeSnapshotValue,
  encodeSnapshotValue,
} from "@sovnation/engine/snapshot/SnapshotCodec";
import {
  chronicleIn,
  withChronicle,
} from "../../../src/client/story/ChronicleBytes";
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

  it("changes nothing of the game that is restored", async () => {
    const game = await setup("plains");
    const { bytes } = await roundTrip(game, "plains");
    const both = withChronicle(bytes, told);
    expect(readSnapshotHeader(both)).toEqual(readSnapshotHeader(bytes));
    const restored = await restoreTestGame(both, "plains");
    expect(diffGraphs(game, restored)).toEqual([]);
  });
});
