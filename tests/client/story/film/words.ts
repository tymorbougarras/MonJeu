import IntlMessageFormat from "intl-messageformat";
import en from "../../../../resources/lang/en.json";
import fr from "../../../../resources/lang/fr.json";

/** The game's own words, in the language `speak.lang` says: what the tests of
 *  the story read is what a player reads. */
export const speak = { lang: "fr" as "fr" | "en" };

export function translated(
  key: string,
  params: Record<string, string | number> = {},
): string {
  let at: unknown = speak.lang === "fr" ? fr : en;
  for (const part of key.split(".")) {
    at = (at as Record<string, unknown> | undefined)?.[part];
  }
  if (typeof at !== "string") throw new Error(`no words for ${key}`);
  return String(new IntlMessageFormat(at, speak.lang).format(params));
}
