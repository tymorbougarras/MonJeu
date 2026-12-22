import { getCurrentLanguage } from "../Translate";
import type { StoryLang } from "./Places";

/** The story is told in French or in English. */
export function storyLang(): StoryLang {
  return getCurrentLanguage().startsWith("fr") ? "fr" : "en";
}

/** How the map writes it: capitals, and no letter its font doesn't have. */
export function onTheMap(text: string): string {
  return text.toLocaleUpperCase().replace(/’/g, "'").replace(/–/g, "-");
}
