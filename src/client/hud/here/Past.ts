import { battleName } from "../../story/Places";
import { chroniclerOf } from "../../story/Recorder";
import { storyLang } from "../../story/Words";
import { renderDuration } from "../../Utils";
import type { PlayerView } from "../../view";
import { line, type Line, type Look } from "./Look";

/** Ticks after which what happened there is only told to who looks longer. */
const FRESH = 3 * 600;

/** What happened there: battles with a name, and who had the land. */
export function pastLines({ game, x, y, tile }: Look): {
  lines: Line[];
  more: Line[];
} {
  const lines: Line[] = [];
  const more: Line[] = [];
  const past = chroniclerOf(game)?.past?.(Math.floor(x), Math.floor(y));
  if (past === undefined || past === null) return { lines, more };
  const now = game.ticks();
  const lang = storyLang();
  for (const { battle, place, isOver } of past.battles.slice(0, 2)) {
    const name = battleName(place, battle.nth, lang);
    if (!isOver) {
      lines.push(line("sword", "past.battle_now", { name }, { tone: "bad" }));
      continue;
    }
    const ago = now - battle.end;
    const said = line("book", "past.battle", {
      name,
      ago: renderDuration(Math.max(1, Math.round(ago / 10))),
    });
    (ago < FRESH ? lines : more).push(said);
  }
  const owner = game.owner(tile);
  if (!owner.isPlayer()) return { lines, more };
  if (past.first !== null && past.first !== (owner as PlayerView).smallID()) {
    const first = game.playerBySmallID(past.first);
    if (first.isPlayer()) {
      more.push(line("land", "past.first", {}, { who: first as PlayerView }));
    }
  }
  if (past.taken !== null && past.taken > 1) {
    more.push(line("swap", "past.taken", { n: past.taken }));
  } else if (past.since !== null && now - past.since > 100) {
    more.push(
      line("clock", "past.since", {
        time: renderDuration(Math.round((now - past.since) / 10)),
      }),
    );
  }
  return { lines, more };
}
