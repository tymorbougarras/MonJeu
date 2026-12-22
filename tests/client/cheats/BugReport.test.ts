import * as streamWeb from "node:stream/web";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { makeReport, readReport } from "../../../src/client/cheats/BugReport";
import type { CheatDesk } from "../../../src/client/cheats/CheatDesk";
import { readZip, writeZip } from "../../../src/client/cheats/Zip";
import { ClientEnv } from "../../../src/client/ClientEnv";
import { gzip } from "../../../src/client/SavedGamesApi";
import * as workerClient from "../../../src/client/WorkerClient";

vi.mock("../../../src/client/WorkerClient", () => ({
  readSnapshotHeader: vi.fn(async () => ({})),
}));

const GAME = new Uint8Array(4000).map((_, i) => i % 11);
const CAMERA = { x: 812, y: 344, scale: 1.4 };

/** Only what a report reads. */
const desk = {
  snapshot: async () => GAME,
  place: { view: { takePicture: async () => null, gpu: null } },
  game: {
    config: () => ({
      gameConfig: () => ({ gameMap: "World4000", difficulty: "Hard" }),
    }),
    elapsedGameSeconds: () => 754,
    ticks: () => 7740,
  },
  me: () => ({ displayName: () => "Tunisie", isAlive: () => true }),
  countries: () => [1, 2, 3],
  cheats: { gold: "me" },
  pace: 1,
  paused: false,
  cameraNow: () => CAMERA,
} as unknown as CheatDesk;

const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);

describe("a bug report", () => {
  // jsdom has none of these, nor Blob.arrayBuffer.
  beforeAll(() => {
    vi.stubGlobal("ReadableStream", streamWeb.ReadableStream);
    vi.stubGlobal("CompressionStream", streamWeb.CompressionStream);
    vi.stubGlobal("DecompressionStream", streamWeb.DecompressionStream);
    vi.spyOn(ClientEnv, "gitCommit").mockReturnValue("abc123");
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("holds the words, the facts, the game and the picture pasted", async () => {
    const picture = new File([new Uint8Array([9, 9])], "x", {
      type: "image/png",
    });
    const { name, file } = await makeReport(desk, "  Le port tire.  ", picture);
    expect(name).toMatch(/^sovnation-bug-\d{4}-\d\d-\d\d-\d{4}\.zip$/);
    const files = await readZip(new Uint8Array(await file.arrayBuffer()));
    expect(files.map((f) => f.name)).toEqual([
      "note.txt",
      "infos.json",
      "partie.sovsave",
      "capture.png",
    ]);
    const text = (i: number) => new TextDecoder().decode(files[i].bytes);
    expect(text(0)).toBe("Le port tire.\n");
    expect(JSON.parse(text(1))).toMatchObject({
      version: "abc123",
      tick: 7740,
      country: "Tunisie",
      countriesLeft: 3,
      cheats: { gold: "me" },
      camera: CAMERA,
    });
  });

  it("opens on the same game, looked at from the same place", async () => {
    const { file } = await makeReport(desk, "", null);
    expect(await readReport(file)).toEqual({ snapshot: GAME, camera: CAMERA });
  });

  it("opens a save taken out of one, and one put in a folder", async () => {
    const save = await gzip(GAME);
    expect(await readReport(blob(save))).toEqual({
      snapshot: GAME,
      camera: null,
    });
    const moved = writeZip(
      [
        { name: "bug/partie.sovsave", bytes: save },
        { name: "bug/infos.json", bytes: new TextEncoder().encode("{ oops") },
      ],
      new Date(),
    );
    expect(await readReport(blob(moved))).toEqual({
      snapshot: GAME,
      camera: null,
    });
  });

  it("refuses a file without a game, and a game it can't read", async () => {
    const empty = writeZip([{ name: "a.txt", bytes: GAME }], new Date());
    await expect(readReport(blob(empty))).rejects.toThrow("no game");
    vi.mocked(workerClient.readSnapshotHeader).mockRejectedValueOnce(
      new Error("not a snapshot"),
    );
    await expect(readReport(blob(await gzip(GAME)))).rejects.toThrow(
      "not a snapshot",
    );
  });
});
