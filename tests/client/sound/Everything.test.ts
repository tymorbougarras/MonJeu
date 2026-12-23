import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { IntentSchema } from "@sovnation/engine-api/Schemas";
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import {
  BOMBS,
  BUILT,
  LOST,
  NEWS,
  REFUSED,
  UNSEEN,
  WORLD,
} from "../../../src/client/controllers/SoundEffectController";
import { BEASTS, SEA } from "../../../src/client/sound/Life";
import { PLACES, SIGHTS } from "../../../src/client/sound/Places";
import { BED_NAMES, SOUND_EFFECTS } from "../../../src/client/sound/Sounds";
import { getDefaultKeybinds } from "../../../src/client/UserSettings";
import {
  COUNTRIES,
  FATES,
  INFLUENCES,
  KEYS,
  type Line,
  LIVES,
  MESSAGES,
  NEWS_OF_A_TICK,
  ORDERS,
  SCREEN,
  type Sound,
  TURNED_DOWN,
  WORDS,
  WORLD_ROUND,
} from "./everything";
import { tableau } from "./tableau";

const ROOT = path.join(__dirname, "../../..");
const en = JSON.parse(
  fs.readFileSync(path.join(ROOT, "resources/lang/en.json"), "utf8"),
);

/** What one of each kind of unit is heard as, from its building to its end. */
function soundsOf(type: UnitType): Sound[] {
  const bomb = BOMBS[type];
  return [
    BUILT[type],
    PLACES.get(type),
    LOST[type],
    bomb?.launch,
    bomb?.omen?.cue,
    bomb?.hit,
    ...(LIVES[type]?.sounds ?? []),
  ].filter((s) => s !== undefined);
}

const lines: Line[] = [
  ...Object.values(ORDERS),
  ...Object.values(LIVES).filter((l) => l !== null),
  ...FATES,
  ...Object.values(INFLUENCES),
  ...Object.values(NEWS_OF_A_TICK),
  ...Object.values(KEYS),
  ...Object.values(MESSAGES),
  ...WORLD_ROUND,
  ...COUNTRIES,
  ...Object.values(SCREEN).flat(),
];

/** Every sound this table gives to something. */
const given = new Set<string>([
  ...lines.flatMap((l) => l.sounds),
  ...Object.values(UnitType).flatMap(soundsOf),
  ...Object.values(WORLD),
  ...Object.values(NEWS),
  ...Object.values(UNSEEN),
  ...Object.values(BEASTS),
  ...Object.values(SEA).filter((v) => v !== null),
  ...Object.values(SIGHTS),
  ...Object.keys(en.wonder.name).map((k) => `wonder/${k}`),
]);
const names: ReadonlySet<string> = new Set([...SOUND_EFFECTS, ...BED_NAMES]);

describe("everything has a sound", () => {
  it("has a sound or a reason on every line, and sounds that exist", () => {
    expect(lines.filter((l) => l.sounds.length === 0 && !l.why)).toEqual([]);
    expect([...given].filter((s) => !names.has(s))).toEqual([]);
  });

  it("gives every sound there is to something", () => {
    expect([...names].filter((s) => !given.has(s))).toEqual([]);
  });

  it("knows every order", () => {
    const known = IntentSchema.options.map((o) => o.shape.type.value);
    expect(Object.keys(ORDERS).sort()).toEqual([...known].sort());
  });

  it("hears every building, vehicle and weapon", () => {
    expect(
      Object.values(UnitType).filter((t) => soundsOf(t).length === 0),
    ).toEqual([]);
  });

  it("knows every key", () => {
    expect(Object.keys(KEYS).sort()).toEqual(
      Object.keys(getDefaultKeybinds(false)).sort(),
    );
  });

  it("hears all that lives in the sea, and the famous places", () => {
    // What state it is in, and the wrecks: they have their own (life/wreck).
    const sea = Object.keys(en.sea).filter(
      (k) => typeof en.sea[k] === "string",
    );
    expect(Object.keys(SEA).sort()).toEqual(sea.sort());
    expect(Object.keys(SIGHTS).sort()).toEqual(
      Object.keys(en.nature.sight).sort(),
    );
  });

  it("hears every message", () => {
    const heard = (key: string) =>
      key in NEWS ||
      key in UNSEEN ||
      key in MESSAGES ||
      key.startsWith(REFUSED) ||
      TURNED_DOWN.includes(key) ||
      WORDS.includes(key);
    const keys = Object.keys(en.events_display);
    expect(keys.filter((k) => !heard(k))).toEqual([]);
    // Nor does it answer for one that is gone.
    const all = [NEWS, UNSEEN, MESSAGES].flatMap((m) => Object.keys(m));
    expect(
      [...all, ...TURNED_DOWN, ...WORDS].filter((k) => !keys.includes(k)),
    ).toEqual([]);
  });

  it("plays every sound somewhere in the client", () => {
    const dir = path.join(ROOT, "src/client");
    const code = fs
      .readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.endsWith("sound/Sounds.ts"))
      .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
      .join("\n");
    const played = (name: string) =>
      code.includes(`"${name}"`) ||
      code.includes(`\`${name}\``) ||
      code.includes(`data-sound="${name.slice(3)}"`) ||
      // Read off the wonders themselves.
      name.startsWith("wonder/");
    expect([...names].filter((n) => !played(n))).toEqual([]);
  });

  // Tymor loves it as it is: whoever changes one of these must ask first.
  it("leaves the MIRV exactly as it sounds", () => {
    const MIRV = {
      "alert/nuclear-mirv": "f7e95fc5264e2e5a1f497c831dd52f9d",
      "war/mirv-end": "6c23f39784c1cd9aea1e722813e5a7a2",
      "war/mirv-lance-1": "8bf730961e1a7d0fe2cd9ec4c86bd28f",
      "war/mirv-lance-2": "dc20dc2e7fb1e24ef88f0738cc127fde",
      "war/mirv-lance-3": "b68ce72c8ecb1de7e466c6c23ee2d231",
      "war/mirv-lance-4": "76fe63791744fbc7f7c3fe815e0aca09",
      "war/mirv-launch": "26b653a40b135f87dc5c7edc872ac624",
      "war/mirv-opens": "42613f637f51f364e204576babdabd85",
      "war/omen-mirv": "39ae2bd2bb24f86203ffcc1c3c44ef66",
    };
    const md5 = (name: string) =>
      createHash("md5")
        .update(
          fs.readFileSync(path.join(ROOT, `resources/sounds/sov/${name}.mp3`)),
        )
        .digest("hex");
    expect(
      Object.fromEntries(Object.keys(MIRV).map((n) => [n, md5(n)])),
    ).toEqual(MIRV);
  });

  // SONS=<file> npx vitest --project client tests/client/sound/Everything
  it.runIf(process.env.SONS)("writes the table people read", () => {
    fs.mkdirSync(path.dirname(process.env.SONS!), { recursive: true });
    fs.writeFileSync(process.env.SONS!, tableau({ soundsOf }));
  });
});
