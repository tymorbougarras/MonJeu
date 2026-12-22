/**
 * "Report a bug": one file with the player's words, a picture of the map, the
 * picture they pasted, the game as it stands and what it runs on. Opening it
 * goes on from exactly there. Nothing is sent anywhere: the file is theirs.
 */

import { ClientEnv } from "../ClientEnv";
import { gunzip, gzip } from "../SavedGamesApi";
import { currentDa } from "../sovnation/Da";
import { renderClock, translateText } from "../Utils";
import { readSnapshotHeader } from "../WorkerClient";
import type { CheatDesk } from "./CheatDesk";
import { readZip, writeZip, type ZipFile } from "./Zip";

/** Names inside the file. */
const NOTE = "note.txt";
const FACTS = "infos.json";
const MAP = "carte.jpg";
const GAME = "partie.sovsave";
/** The map's picture, wide enough to read names on. */
const PICTURE_WIDTH = 1920;

export interface Report {
  name: string;
  file: Blob;
}

export async function makeReport(
  desk: CheatDesk,
  note: string,
  picture: File | null,
): Promise<Report> {
  const now = new Date();
  const [snapshot, map] = await Promise.all([
    desk.snapshot(),
    desk.place.view.takePicture(PICTURE_WIDTH),
  ]);
  const text = new TextEncoder();
  const files: ZipFile[] = [
    { name: NOTE, bytes: text.encode(`${note.trim()}\n`) },
    {
      name: FACTS,
      bytes: text.encode(JSON.stringify(factsOf(desk, now), null, 2)),
    },
    { name: GAME, bytes: await gzip(snapshot) },
  ];
  const drawn = map === null ? null : await jpeg(map);
  if (drawn !== null) files.push({ name: MAP, bytes: drawn });
  if (picture !== null) {
    files.push({
      name: `capture.${picture.type === "image/jpeg" ? "jpg" : "png"}`,
      bytes: new Uint8Array(await picture.arrayBuffer()),
    });
  }
  return {
    name: `sovnation-bug-${stamp(now)}.zip`,
    file: new Blob([writeZip(files, now) as BlobPart], {
      type: "application/zip",
    }),
  };
}

function factsOf(desk: CheatDesk, now: Date): Record<string, unknown> {
  const { game } = desk;
  const config = game.config().gameConfig();
  const me = desk.me();
  return {
    version: ClientEnv.gitCommit(),
    date: now.toISOString(),
    minute: renderClock(game.elapsedGameSeconds()),
    tick: game.ticks(),
    map: config.gameMap,
    difficulty: config.difficulty,
    country: me?.displayName() ?? null,
    alive: me?.isAlive() ?? false,
    countriesLeft: desk.countries().length,
    cheats: desk.cheats,
    speed: desk.pace,
    paused: desk.paused,
    camera: desk.cameraNow(),
    style: currentDa(),
    language: document.documentElement.lang,
    browser: navigator.userAgent,
    graphics: desk.place.view.gpu?.renderer ?? null,
    screen: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
  };
}

function jpeg(canvas: HTMLCanvasElement): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) return resolve(null);
        void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)));
      },
      "image/jpeg",
      0.88,
    );
  });
}

/** 2026-12-22-0812: sorts by date in a folder. */
function stamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return `${day}-${pad(d.getHours())}${pad(d.getMinutes())}`;
}

export function download({ name, file }: Report): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Once the browser has taken it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The game in a report, or in a save taken out of one. Throws without one. */
export async function readReport(file: Blob): Promise<Uint8Array> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const game = zipped
    ? (await readZip(bytes)).find((f) => f.name.endsWith(GAME))?.bytes
    : bytes;
  if (game === undefined) throw new Error("no game in this file");
  const snapshot = await gunzip(game);
  // Throws on what is no save, before the page leaves for it.
  await readSnapshotHeader(snapshot);
  return snapshot;
}

export async function openReport(file: Blob, desk: CheatDesk): Promise<void> {
  let snapshot: Uint8Array;
  try {
    snapshot = await readReport(file);
  } catch (err) {
    console.warn("This file holds no game", err);
    desk.say(translateText("cheat_panel.report.unreadable"), "bad");
    return;
  }
  await desk.restart(snapshot, {
    curtain: translateText("cheat_panel.curtain.report"),
    welcome: translateText("cheat_panel.report.opened"),
    camera: null,
    paused: true,
    tab: "tools",
    autosaveID: null,
  });
}
