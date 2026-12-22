import { CITIES, SEAS } from "./PlaceList";

/**
 * Where a battle is, in words: the nearest city of the real Earth, or the sea
 * it was fought on. The names live in PlaceList.ts; this file puts them on the
 * map and writes "Bataille de Varsovie" or "Battle of the North Sea".
 */

export interface Place {
  /** The English name: what the chronicle keeps, whatever the language. */
  key: string;
  fr: string;
  x: number;
  y: number;
  sea: boolean;
}

export type StoryLang = "en" | "fr";

/** The tile of a point of the Earth: earthAt (places/Styles.ts) backwards. */
export function tileAt(
  lat: number,
  lon: number,
  mapW: number,
  mapH: number,
): [x: number, y: number] {
  // The map is cut in the Pacific, at 169.6 degrees west.
  const east = lon < -169.6 ? lon + 360 : lon;
  return [((east + 169.6) / 362.7) * mapW, ((90.3 - lat) / 175.5) * mapH];
}

function read(list: string, sea: boolean, w: number, h: number): Place[] {
  return list
    .trim()
    .split("\n")
    .map((line) => {
      const [, lat, lon, names] = /^(\S+) (\S+) (.+)$/.exec(line)!;
      const [key, fr = key] = names.split("/");
      const [x, y] = tileAt(Number(lat), Number(lon), w, h);
      return { key, fr, x, y, sea };
    });
}

export class Gazetteer {
  private readonly cities: Place[];
  private readonly seas: Place[];

  constructor(
    private readonly mapW: number,
    mapH: number,
  ) {
    this.cities = read(CITIES, false, mapW, mapH);
    this.seas = read(SEAS, true, mapW, mapH);
  }

  /** The place nearest to a tile, and how far it is. */
  nearest(x: number, y: number, sea: boolean): { place: Place; far: number } {
    let place = this.cities[0];
    let least = Infinity;
    for (const p of sea ? this.seas : this.cities) {
      // The Earth is round: Fiji is close to Samoa.
      const dx = Math.abs(p.x - x);
      const far = Math.hypot(Math.min(dx, this.mapW - dx), p.y - y);
      if (far < least) {
        least = far;
        place = p;
      }
    }
    return { place, far: least };
  }

  find(key: string, sea: boolean): Place | undefined {
    return (sea ? this.seas : this.cities).find((p) => p.key === key);
  }
}

/** Tiles: closer than this to the middle of a city, one is in it. */
const IN_CITY = 6;

/** French names whose h is silent: "d'Helsinki", but "de Hambourg". */
const SILENT_H = new Set(
  (
    "Halifax Harare Hargeisa Helena Helsinki Hermosillo Hérat Héraklion " +
    "Hiroshima Hobart Hodeïda Honiara Honolulu Hyderabad"
  ).split(" "),
);
const VOWEL = /^[AEIOUŒ]/i;

/** "de Varsovie", "d'Odessa", "du Caire", "de La Havane". */
export function ofCity(name: string): string {
  if (name.startsWith("Le ")) return "du " + name.slice(3);
  if (name.startsWith("Les ")) return "des " + name.slice(4);
  // Ouagadougou begins with a w sound.
  const elides =
    SILENT_H.has(name) ||
    (VOWEL.test(name.normalize("NFD")) && !name.startsWith("Oua"));
  return (elides ? "d'" : "de ") + name;
}

/** Waters one is in; the others are coasts and islands one is off. */
const FR_WATER =
  /^(golfe|Golfe|détroit|canal|Pacifique|Atlantique|océan|baie|Grande Baie|Manche|Baltique|Adriatique|Caspienne|Kattegat|Saint-Laurent|Caraïbes)/;
const EN_WATER =
  /(Sea|Gulf|Bay|Channel|Ocean|Strait|Atlantic|Pacific|Bight)\b|^the (Baltic|Adriatic|Aegean|Caspian|Caribbean|Kattegat|Saint Lawrence)$/;

/**
 * Where a tile is, for a sentence: "à Lyon", "près du Caire", "en mer du
 * Nord", "au large de la Crète"; "in Lyon", "near Cairo", "off Crete". `far`
 * is what `nearest` says.
 */
export function atPlace(
  place: Pick<Place, "key" | "fr" | "sea">,
  far: number,
  lang: StoryLang,
): string {
  const { key, fr, sea } = place;
  if (lang === "en") {
    if (!sea) return `${far <= IN_CITY ? "in" : "near"} ${key}`;
    if (key === "the Equator") return `near ${key}`;
    return `${EN_WATER.test(key) ? "in" : "off"} ${key}`;
  }
  if (!sea) {
    if (far > IN_CITY) return `près ${ofCity(fr)}`;
    if (fr.startsWith("Le ")) return `au ${fr.slice(3)}`;
    return fr.startsWith("Les ") ? `aux ${fr.slice(4)}` : `à ${fr}`;
  }
  if (fr.startsWith("de la mer ")) return `en ${fr.slice(6)}`;
  if (fr === "de l'équateur") return `près ${fr}`;
  const [of] = /^(?:de la |de l'|du |des |de |d')/.exec(fr)!;
  const name = fr.slice(of.length);
  if (!FR_WATER.test(name)) return `au large ${fr}`;
  const the = { "de la ": "la ", "de l'": "l'", "du ": "le ", "des ": "les " };
  return `dans ${the[of as keyof typeof the] ?? ""}${name}`;
}

const EN_NTH = ["", "", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const FR_NTH = [
  "",
  "",
  "Deuxième",
  "Troisième",
  "Quatrième",
  "Cinquième",
  "Sixième",
];

function englishNth(nth: number): string {
  const teen = nth % 100 > 10 && nth % 100 < 14;
  const end = teen ? "th" : (["th", "st", "nd", "rd"][nth % 10] ?? "th");
  return EN_NTH[nth] ?? `${nth}${end}`;
}

/**
 * A battle's name on two lines: what it is, then where. `nth` counts the
 * battles of that place: only the second and later ones say so.
 */
export function battleLines(
  place: Pick<Place, "key" | "fr" | "sea">,
  nth: number,
  lang: StoryLang,
): [string, string] {
  if (lang === "fr") {
    const of = place.sea ? place.fr : ofCity(place.fr);
    // The little word stays with "Bataille", the great line is the place.
    const cut = /^(?:de la |de l'|du |des |de |d')/.exec(of)![0];
    const what =
      nth > 1
        ? `${FR_NTH[nth] ?? `${nth}e`} bataille ${cut}`
        : `Bataille ${cut}`;
    return [what.trim(), of.slice(cut.length)];
  }
  const what = nth > 1 ? `${englishNth(nth)} Battle of` : "Battle of";
  return place.key.startsWith("the ")
    ? [`${what} the`, place.key.slice(4)]
    : [what, place.key];
}

/** The same on one line: "Bataille d'Odessa". */
export function battleName(
  place: Pick<Place, "key" | "fr" | "sea">,
  nth: number,
  lang: StoryLang,
): string {
  const [what, where] = battleLines(place, nth, lang);
  return what.endsWith("'") ? what + where : `${what} ${where}`;
}
