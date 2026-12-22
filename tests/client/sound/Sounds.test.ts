import fs from "fs";
import path from "path";
import {
  BED_NAMES,
  bedFile,
  cueFiles,
  FILM_TRACK,
  GAME_TRACKS,
  MENU_TRACK,
  SOUND_EFFECTS,
} from "../../../src/client/sound/Sounds";
import { DAS } from "../../../src/client/sovnation/Da";

const RESOURCES = path.join(__dirname, "../../../resources");
const SOUNDS = path.join(RESOURCES, "sounds/sov");

/** Every file the game may ask for. */
const asked = new Set(
  [
    ...SOUND_EFFECTS.flatMap((c) => DAS.flatMap((da) => cueFiles(c, da))),
    ...BED_NAMES.map(bedFile),
    MENU_TRACK,
    FILM_TRACK,
    ...GAME_TRACKS.calm,
    ...GAME_TRACKS.war,
  ].map((url) => url.slice(url.indexOf("sounds/sov/") + "sounds/sov/".length)),
);

/** Every file there is. */
const there = fs
  .readdirSync(SOUNDS, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".mp3"))
  .map((f) => f.split(path.sep).join("/"));

describe("the sounds and their files", () => {
  it("has a file for every sound of the game, in every art direction", () => {
    const missing = [...asked].filter((f) => !there.includes(f));
    expect(missing).toEqual([]);
  });

  it("ships no file that nothing plays", () => {
    expect(there.filter((f) => !asked.has(f))).toEqual([]);
  });

  it("stays light: nothing but the music is over 350 KB", () => {
    const heavy = there
      .filter((f) => !f.startsWith("music/"))
      .filter((f) => fs.statSync(path.join(SOUNDS, f)).size > 350 * 1024);
    expect(heavy).toEqual([]);
  });
});
