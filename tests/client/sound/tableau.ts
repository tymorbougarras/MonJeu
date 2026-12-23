import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { WorldEventKind } from "@sovnation/engine-lib/game/WorldEvents";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import {
  NEWS,
  REFUSED,
  UNSEEN,
  WORLD,
} from "../../../src/client/controllers/SoundEffectController";
import { BEASTS, SEA } from "../../../src/client/sound/Life";
import { SIGHTS } from "../../../src/client/sound/Places";
import {
  BED_NAMES,
  bedFile,
  cueFiles,
  type SoundEffect,
} from "../../../src/client/sound/Sounds";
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

const ROOT = path.join(__dirname, "../../..");
/** What is live: a sound is new or redone against it. */
const LIVE = process.env.SONS_LIVE ?? "7ff8ec5d";

/** UnitType is written the way the texts name it, but for a few. */
const KIND: Partial<Record<UnitType, string>> = {
  [UnitType.TransportShip]: "Bateau de soldats",
  [UnitType.Shell]: "Obus",
  [UnitType.SAMMissile]: "Missile antimissile",
  [UnitType.MIRVWarhead]: "Ogive du MIRV",
};

const WORLD_NAMES: Record<WorldEventKind, string> = {
  [WorldEventKind.Pirates]: "Pirates",
  [WorldEventKind.SeaStorm]: "Tempête en mer",
  [WorldEventKind.Hurricane]: "Ouragan",
  [WorldEventKind.Heatwave]: "Canicule",
  [WorldEventKind.Drought]: "Sécheresse",
  [WorldEventKind.Flood]: "Crue, mousson",
  [WorldEventKind.GreatCold]: "Grand froid",
  [WorldEventKind.Earthquake]: "Séisme",
  [WorldEventKind.Volcano]: "Volcan",
  [WorldEventKind.ForestFire]: "Feux de forêt",
  [WorldEventKind.ResourceBoom]: "Boom des ressources",
  [WorldEventKind.MarketCrash]: "Krach",
  [WorldEventKind.Epidemic]: "Épidémie",
  [WorldEventKind.PortStrike]: "Grève des ports",
  [WorldEventKind.Tsunami]: "Tsunami",
  [WorldEventKind.Sandstorm]: "Tempête de sable",
  [WorldEventKind.SeaIce]: "Mer gelée",
  [WorldEventKind.Coup]: "Coup d'État",
  [WorldEventKind.NewDeposit]: "Nouveau gisement",
  [WorldEventKind.Locusts]: "Sauterelles",
};

/** "{n, plural, one {Capybara} other {# capybaras}}" as its last form. */
function flat(text: string): string {
  const at = text.search(/\{\w+, (plural|select),/);
  if (at < 0) return text;
  let depth = 0;
  let from = 0;
  let last = "";
  for (let i = at; i < text.length; i++) {
    if (text[i] === "{" && ++depth === 2) from = i + 1;
    if (text[i] !== "}") continue;
    if (depth-- === 2) last = text.slice(from, i);
    if (depth === 0) {
      return flat(text.slice(0, at) + last + text.slice(i + 1));
    }
  }
  return text;
}

/** The table everybody reads, in French, one line per thing. */
export function tableau(of: { soundsOf: (t: UnitType) => Sound[] }): string {
  const texts = (lang: string) =>
    JSON.parse(
      fs.readFileSync(path.join(ROOT, `resources/lang/${lang}.json`), "utf8"),
    );
  const fr = texts("fr");
  const changed = new Map(
    execSync(
      `git diff --name-status --no-renames ${LIVE} -- resources/sounds/sov`,
      {
        cwd: ROOT,
        encoding: "utf8",
      },
    )
      .trim()
      .split("\n")
      .map((l) => l.split("\t") as [string, string])
      .map(([how, file]) => [file.slice("resources/".length), how]),
  );
  const beds: ReadonlySet<string> = new Set(BED_NAMES);
  const state = (sound: Sound): "nouveau" | "refait" | "en place" => {
    const files = beds.has(sound)
      ? [bedFile(sound as Parameters<typeof bedFile>[0])]
      : cueFiles(sound as SoundEffect, "atlas");
    const how = files.map((f) =>
      changed.get(f.slice(f.indexOf("sounds/sov/")).replace(/\.\w{8,}\./, ".")),
    );
    if (how.every((h) => h === "A")) return "nouveau";
    return how.some((h) => h !== undefined) ? "refait" : "en place";
  };

  let total = 0;
  let silent = 0;
  const out: string[] = [];
  const row = (what: string, line: Omit<Line, "what">) => {
    total++;
    const sounds = [...new Set(line.sounds)];
    if (sounds.length === 0) {
      silent++;
      out.push(`| ${what} | aucun, voulu | ${line.why} |`);
      return;
    }
    const states = new Set(sounds.map(state));
    const told = [...states].sort().reverse().join(", ");
    out.push(
      `| ${what} | ${told} | ${sounds.map((s) => `\`${s}\``).join(" ")}${line.when ? ` (${line.when})` : ""} |`,
    );
  };
  const part = (title: string, note = "") => {
    out.push("", `## ${title}`, "");
    if (note) out.push(note, "");
    out.push("| Quoi | Son | Lesquels |", "| --- | --- | --- |");
  };
  const all = (lines: readonly Line[]) => lines.forEach((l) => row(l.what, l));
  /** Many things with one sound: one line for each sound. */
  const bySound = (
    of: Readonly<Record<string, Sound | null>>,
    name: (key: string) => string,
    why: string,
  ) => {
    const groups = new Map<Sound | null, string[]>();
    for (const [key, sound] of Object.entries(of)) {
      groups.set(sound, [...(groups.get(sound) ?? []), name(key)]);
    }
    for (const [sound, names] of groups) {
      const what = names.join(" · ");
      row(what, { sounds: sound === null ? [] : [sound], why });
      total += names.length - 1;
      if (sound === null) silent += names.length - 1;
    }
  };

  part(
    "1. Ce que le joueur ordonne",
    "Toujours entendu, doucement, où que soit la vue.",
  );
  all(Object.values(ORDERS));
  part("2. Les touches");
  const keys = new Map<string, Line>();
  for (const line of Object.values(KEYS)) keys.set(line.what, line);
  all([...keys.values()]);
  part(
    "3. Les bâtiments, les engins, les armes",
    "Du chantier à la fin. Ceux des autres : de près seulement, moitié moins fort.",
  );
  const units: Record<string, string> = fr.unit_type;
  for (const type of Object.values(UnitType)) {
    const key = type.toLowerCase().replace(/[ -]/g, "_");
    row(KIND[type] ?? units[key] ?? type, {
      sounds: of.soundsOf(type),
      when: LIVES[type]?.what,
    });
  }
  part("4. La vie d'un bâtiment");
  all(FATES);
  part("5. Les influences");
  all(Object.values(INFLUENCES));
  part("6. Les événements du monde");
  for (const [kind, sound] of Object.entries(WORLD)) {
    row(WORLD_NAMES[Number(kind) as WorldEventKind], { sounds: [sound] });
  }
  part("7. Le temps, les saisons, l'histoire");
  all(WORLD_ROUND);
  part(
    "8. Les paysages, le jour et la nuit",
    "Ils passent l'un dans l'autre avec la vue, l'heure et la hauteur.",
  );
  all(COUNTRIES);
  part("9. Les lieux célèbres", "Entendus quand on s'approche.");
  bySound(SIGHTS, (k) => fr.nature.sight[k], "");
  part("10. Les merveilles", "Chacune a sa voix, entendue de près.");
  for (const [key, name] of Object.entries<string>(fr.wonder.name)) {
    row(name, { sounds: [`wonder/${key}` as Sound] });
  }
  part("11. Les animaux", "Un à la fois, quand on s'approche.");
  bySound(BEASTS, (k) => flat(fr.here.beast[k] ?? k).replace("# ", ""), "");
  part("12. La mer", "Pareil.");
  bySound(
    SEA,
    (k) => fr.sea[k],
    "on l'entend déjà tout le temps qu'on est dessus (récif, rivière)",
  );
  part("13. Ce que le jeu annonce");
  all(Object.values(NEWS_OF_A_TICK));
  part("14. L'interface, écran par écran", "Dans la matière de chaque style.");
  for (const [place, lines] of Object.entries(SCREEN)) {
    for (const line of lines) row(`${place} : ${line.what}`, line);
  }
  part("15. Les messages, un par un");
  const said = (key: string) =>
    flat(String(fr.events_display[key] ?? key))
      .replace(/\|/g, "/")
      .slice(0, 90);
  const messages: Record<string, Sound> = { ...NEWS, ...UNSEEN };
  for (const [key, line] of Object.entries(MESSAGES)) {
    messages[key] ??= line.sounds[0];
  }
  for (const key of Object.keys(texts("en").events_display)) {
    if (WORDS.includes(key)) continue;
    const refused = key.startsWith(REFUSED) || TURNED_DOWN.includes(key);
    row(said(key), { sounds: [refused ? "ui/refuse" : messages[key]] });
  }

  return [
    "# Tous les sons du jeu",
    "",
    `${total} choses du jeu regardées une par une, ${total - silent} s'entendent. Les ${silent} autres n'ont pas de son exprès, et la raison est écrite.`,
    "",
    "Par rapport au jeu en ligne : « nouveau », le son n'existait pas ; « refait », il a été repris ; « en place », il n'a pas changé, mais il peut être joué ici pour la première fois. Les noms entre accents graves sont ceux des fichiers. Le son du MIRV n'a pas bougé.",
    "",
    "Un contrôle automatique lit la même liste : un nouveau bâtiment, ordre, message ou touche sans son ni raison l'arrête.",
    ...out,
    "",
  ].join("\n");
}
