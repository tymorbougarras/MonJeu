import manifest from "resources/maps/world4000/manifest.json";
import { sanitizePersona } from "../PlayerName";

/**
 * The Earth's nations by the English name the engine gives them, for those
 * that are real countries: their flag is a country code. The map's regions
 * (Texas, Quebec, Siberia…) are named by REGION_NAMES below.
 */
const CODE_BY_NAME = new Map<string, string>(
  (manifest.nations as { flag?: string; name: string }[])
    .filter((n) => n.flag !== undefined && /^[a-z]{2}$/.test(n.flag))
    .map((n) => [n.name, n.flag as string]),
);

/**
 * The regions that are not countries, in the languages the game speaks,
 * where their name differs from the English one: Intl only names countries.
 */
const REGION_NAMES: Record<string, Record<string, string>> = {
  fr: {
    "British Columbia": "Colombie-Britannique",
    California: "Californie",
    // Flies the American flag, but isn't the United States.
    Hawaii: "Hawaï",
    "Newfoundland and Labrador": "Terre-Neuve-et-Labrador",
    "Northwest Territories": "Territoires du Nord-Ouest",
    Quebec: "Québec",
    Siberia: "Sibérie",
  },
};

/** Names a player's label has no room for, as people shorten them. */
const SHORT_NAMES: Record<string, Record<string, string>> = {
  fr: {
    cf: "Centrafrique",
    cd: "RD Congo",
    cg: "Congo",
    pg: "Papouasie",
    mm: "Birmanie",
  },
  en: { cf: "Central Africa", cd: "DR Congo", cg: "Congo", mm: "Myanmar" },
};

let namesLang = "";
const names = new Map<string, string>();

function pageLang(): string {
  return typeof document === "undefined"
    ? "en"
    : document.documentElement.lang || "en";
}

/** A country's name in a language, from its two-letter code. */
export function countryName(code: string, lang: string, fallback: string) {
  if (!/^[a-z]{2}$/i.test(code)) return fallback;
  try {
    return (
      new Intl.DisplayNames([lang], { type: "region" }).of(
        code.toUpperCase(),
      ) ?? fallback
    );
  } catch {
    return fallback;
  }
}

/**
 * A nation's name as the page's language says it: "Germany" is "Allemagne"
 * in French. The engine only knows the English name (it is part of the
 * simulation, the same on every client), so the client translates it where
 * it shows it. English, and any name that is neither one of the Earth's
 * countries nor a region with a local name, come back unchanged.
 */
export function localNationName(name: string): string {
  const lang = pageLang();
  if (lang === "en" || lang.startsWith("en-")) return name;
  if (lang !== namesLang) {
    names.clear();
    namesLang = lang;
  }
  let local = names.get(name);
  if (local === undefined) {
    const code = CODE_BY_NAME.get(name);
    local =
      REGION_NAMES[lang.split("-")[0]]?.[name] ??
      (code === undefined ? name : countryName(code, lang, name));
    names.set(name, local);
  }
  return local;
}

/**
 * What a player who plays as a country is called: "Tunisie" for the flag
 * "tn", in the page's language, cut to what a player name may hold. A region
 * ("Texas") goes by its name on the map. Null for a flag that is no country.
 */
export function playerNameOfNation(flag: string | undefined): string | null {
  if (flag === undefined) return null;
  const lang = pageLang();
  const short = SHORT_NAMES[lang.split("-")[0]]?.[flag];
  if (short !== undefined) return short;
  if (/^[a-z]{2}$/.test(flag)) {
    return sanitizePersona(countryName(flag, lang, ""));
  }
  const region = nationOfFlag(flag);
  return region === null ? null : sanitizePersona(localNationName(region.name));
}

/** The map's nation flying this flag, the country itself before its regions. */
export function nationOfFlag(
  flag: string,
): { name: string; coordinates: number[] } | null {
  const own = manifest.nations.filter((n) => n.flag === flag);
  return (
    own.find((n) => n.name === countryName(flag, "en", "")) ?? own[0] ?? null
  );
}

/** Whether the Earth has a nation of this English name flying this flag. */
export function isNation(name: string, flag: string): boolean {
  return manifest.nations.some((n) => n.name === name && n.flag === flag);
}
