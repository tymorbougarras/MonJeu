import type { OfIconName } from "../../components/OfIcon";
import type { SeaKind, SeaState } from "../../render/gl/sea/SeaAt";
import { translateText } from "../../Utils";
import { line, type Line, type Look, type Sheet, type Tone } from "./Look";
import { whereIs } from "./Where";

const ICONS: Readonly<Record<SeaKind, OfIconName>> = {
  beast: "paw",
  reef: "leaf",
  plant: "leaf",
  work: "house",
  wreck: "ruin",
  thing: "waves",
};

const TONES: Readonly<Record<SeaState, Tone>> = {
  bleached: "warn",
  dead: "warn",
  torn: "warn",
  healing: "good",
  regrowing: "good",
};

/** What lives or lies in the water there: a turtle, a reef, a wreck, nets. */
export function seaThingAt({ game, view, x, y, tile }: Look): Sheet | null {
  const seen = view?.seaAt(x, y) ?? null;
  if (seen === null) return null;
  // None of it is drawn in a dry bed or under the ice, nor seals without any.
  if (game.isDryRiver(tile) || game.isSolidIce(tile) !== seen.onIce) {
    return null;
  }
  const { kind, name, state } = seen;
  const lines: Line[] = [];
  if (state !== null) {
    lines.push({
      icon: "explosion",
      text: translateText(`sea.state.${state}`),
      tone: TONES[state],
    });
  }
  return {
    ...{ key: name, icon: ICONS[kind], title: translateText(name) },
    ...{ owner: null, where: whereIs(game, tile), lines },
    // Nets, a wreck, an oil slick: they look as if they were worth something.
    more: kind === "beast" ? [] : [line("info", "house.only_looks")],
  };
}
