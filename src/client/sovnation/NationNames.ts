import manifest from "resources/maps/world4000/manifest.json";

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
    "Newfoundland and Labrador": "Terre-Neuve-et-Labrador",
    "Northwest Territories": "Territoires du Nord-Ouest",
    Quebec: "Québec",
    Siberia: "Sibérie",
  },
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
      code === undefined
        ? (REGION_NAMES[lang.split("-")[0]]?.[name] ?? name)
        : countryName(code, lang, name);
    names.set(name, local);
  }
  return local;
}
