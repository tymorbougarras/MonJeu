import { unzipped } from "@sovnation/shared/FetchGameMapLoader";
import { describe, expect, it } from "vitest";
import { gzipSync } from "zlib";

describe("Map files", () => {
  const map = new Uint8Array([32, 32, 160, 96, 0, 1, 2, 3]);

  it("are unzipped when the host stores them zipped", async () => {
    const zipped = new Uint8Array(gzipSync(map));
    expect([...(await unzipped(zipped))]).toEqual([...map]);
  });

  it("come through as they are otherwise", async () => {
    expect(await unzipped(map)).toBe(map);
  });
});
