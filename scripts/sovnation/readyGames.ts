/**
 * Makes the ready games of the solo test panel (READY_GAMES): one solo game on
 * Earth, played ahead by the engine alone and saved as the minutes pass. Each
 * time the player moves into the strongest country that has a coast, with
 * whatever it has built: something of everything to test.
 *
 *   npx tsx scripts/sovnation/readyGames.ts          # about ten minutes
 *
 * To run again when snapshots of today can no longer be read, or when the
 * rules have moved so much that such a game no longer looks like one:
 * tests/ReadyGames.test.ts opens all of them.
 */
import type { CheatRules } from "@sovnation/engine-api/Cheats";
import {
  Difficulty,
  GameMapSize,
  GameMapType,
  GameMode,
  GameType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { MapManifest } from "@sovnation/engine-api/game/MapFiles";
import type { GameStartInfo, Intent } from "@sovnation/engine-api/Schemas";
import type { Player } from "@sovnation/engine/game/Game";
import { createGameRunner } from "@sovnation/engine/GameRunner";
import {
  type GameMapLoader,
  loadMapFiles,
} from "@sovnation/shared/GameMapLoader";
import {
  SOLO_FINALE_MINUTE,
  SOLO_STARTING_GOLD,
  SOLO_WIN_THRESHOLD_TENTHS,
} from "@sovnation/shared/SovRules";
import { execFileSync } from "child_process";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { gzipSync } from "zlib";
import { READY_GAMES } from "../../src/client/cheats/ReadyGames";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "resources"));

const CLIENT = "READYPLR";
const COUNTRY = { name: "France", flag: "fr" };
/** A nation's mind plays the country; nobody takes the small one it starts as. */
const YOUNG: CheatRules = { autoplay: true, invincible: "me" };
const GROWN: CheatRules = { autoplay: true };
/** A quarter of the land wins the game (SOLO_WIN_THRESHOLD_TENTHS), and the
 *  strongest gets there before the last of these minutes: from this share of
 *  the land on, the country rests, until a war takes some of it back. */
const PLENTY = 0.18;
const HUNGRY = 0.17;

/** A solo game as the homepage starts it (SinglePlayerModal). */
const start: GameStartInfo = {
  gameID: "READY001",
  lobbyCreatedAt: 0,
  config: {
    gameMap: GameMapType.World4000,
    gameMapSize: GameMapSize.Normal,
    gameType: GameType.Singleplayer,
    gameMode: GameMode.FFA,
    difficulty: Difficulty.Medium,
    bots: 0,
    nations: "default",
    infiniteGold: false,
    infiniteTroops: false,
    instantBuild: false,
    donateGold: false,
    donateTroops: false,
    randomSpawn: false,
    worldEvents: false,
    disabledUnits: [],
    humanStartingGold: SOLO_STARTING_GOLD,
    overtime: { enabled: true, startMinutes: SOLO_FINALE_MINUTE },
    winThresholdTenths: SOLO_WIN_THRESHOLD_TENTHS,
  },
  players: [
    {
      clientID: CLIENT,
      username: COUNTRY.name,
      clanTag: null,
      nation: COUNTRY.flag,
    },
  ],
};

const mapDir = path.join(root, "resources/maps/world4000");
const file = (name: string) => async () =>
  new Uint8Array(await fs.readFile(path.join(mapDir, name)));
const maps: GameMapLoader = {
  getMapData: () => ({
    mapBin: file("map.bin"),
    map4xBin: file("map4x.bin"),
    map16xBin: file("map16x.bin"),
    manifest: async () =>
      JSON.parse(
        await fs.readFile(path.join(mapDir, "manifest.json"), "utf8"),
      ) as MapManifest,
    webpPath: "",
    layerImage: async () => {
      throw new Error("the engine draws nothing");
    },
  }),
};

const { gameMap, gameMapSize } = start.config;
const runner = await createGameRunner(
  start,
  CLIENT,
  await loadMapFiles(maps, gameMap, gameMapSize),
  (update) => {
    if ("errMsg" in update)
      throw new Error(`${update.errMsg}\n${update.stack}`);
  },
);
const { game } = runner;

let turnNumber = 0;
function tick(...intents: Intent[]): void {
  runner.addTurn({
    turnNumber: turnNumber++,
    intents: intents.map((intent) => ({ ...intent, clientID: CLIENT })),
  });
  if (!runner.executeNextTick()) throw new Error(`tick ${game.ticks()} failed`);
}
const rules = (rules: CheatRules): Intent => ({
  type: "cheat_order",
  order: { do: "rules", rules },
});

const { nations } = JSON.parse(
  await fs.readFile(path.join(mapDir, "manifest.json"), "utf8"),
) as MapManifest;
const home = nations.find((n) => n.flag === COUNTRY.flag)?.coordinates;
if (home === undefined) throw new Error(`no ${COUNTRY.name} on the map`);

for (let i = 0; i < 5; i++) tick();
tick({ type: "spawn", tile: game.ref(home[0], home[1]) });
while (game.inSpawnPhase()) tick();
let away = YOUNG;
let resting = false;
tick(rules(away));

const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root })
  .toString()
  .trim();
for (const { minute, file: name } of READY_GAMES) {
  while (game.elapsedGameSeconds() < minute * 60 - 1) {
    tick();
    if (game.ticks() % 100 !== 0) continue;
    if (game.getWinner() !== null) {
      throw new Error(`someone has won at tick ${game.ticks()}`);
    }
    const land = share(game.playerByClientID(CLIENT)!);
    if (resting ? land < HUNGRY : land > PLENTY) {
      resting = !resting;
      tick(rules(resting ? {} : away));
    }
  }
  // A second before the player arrives, their country is theirs again.
  const best = strongest();
  if (best.clientID() !== CLIENT) {
    tick({
      type: "cheat_order",
      order: { do: "play_as", player: best.id(), leaves: COUNTRY },
    });
    // Until it is done, an order would still be the old country's.
    while (best.clientID() !== CLIENT) tick();
  }
  tick(rules({}));
  while (game.elapsedGameSeconds() < minute * 60) tick();

  const snapshot = gzipSync(runner.snapshot(commit), { level: 9 });
  const to = path.join(outDir, name);
  await fs.mkdir(path.dirname(to), { recursive: true });
  await fs.writeFile(to, snapshot);
  const me = game.playerByClientID(CLIENT)!;
  const has = new Map<string, number>();
  for (const u of me.units()) has.set(u.type(), (has.get(u.type()) ?? 0) + 1);
  console.log(
    `${name}: ${(snapshot.length / 1e6).toFixed(1)} MB, ` +
      `${game.players().length} countries, ${game.units().length} units; ` +
      `the player is ${me.name()}, ${(share(me) * 100).toFixed(1)} % of the land, ` +
      `${me.gold()} gold, ` +
      [...has].map(([type, n]) => `${n} ${type}`).join(", "),
  );
  away = GROWN;
  resting = false;
  tick(rules(away));
}

function share(p: Player): number {
  return p.numTilesOwned() / game.numLandTiles();
}

/** The country with the most land and buildings, from those with a port. */
function strongest(): Player {
  const ports = game.players().filter((p) => p.units(UnitType.Port).length > 0);
  const all = ports.length > 0 ? ports : game.players();
  const land = Math.max(...all.map((p) => p.numTilesOwned()));
  const built = Math.max(...all.map((p) => p.units().length));
  const weight = (p: Player) =>
    p.numTilesOwned() / land + p.units().length / built;
  return all.reduce((a, b) => (weight(b) > weight(a) ? b : a));
}
