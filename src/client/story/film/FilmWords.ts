import { renderClock, renderPercent, translateText } from "../../Utils";
import { type BombKind, type Chronicle, countOf } from "../Chronicle";
import { agreement, capital, inCountry, theCountry } from "../Countries";
import { atPlace, battleLines, type Place, type StoryLang } from "../Places";
import { onTheMap } from "../Words";
import type { FilmWords } from "./FilmPainter";
import type { FilmScript, Star } from "./FilmScript";

/** Who and what the film speaks of. */
export interface FilmSubject {
  chronicle: Chronicle;
  script: FilmScript;
  lang: StoryLang;
  nameOf: (id: number) => string;
  placeOf: (m: { place: string | null; sea: boolean }) => Place | undefined;
  /** Seconds of play at a tick. */
  secondsAt: (tick: number) => number;
  me: number;
  /** Small id of who won, 0 when nobody has. */
  winner: number;
  /** The player's rank and part of the land at the end, "12e" and "3 %"; null
   *  for one who has none left. */
  result: { rank: string; land: string } | null;
  /** The tick the player lost their last land, or null. */
  fellAt: number | null;
}

/** "2,1 millions", "223 mille", "840". */
export function many(n: number, lang: StoryLang): string {
  return new Intl.NumberFormat(lang, {
    notation: "compact",
    compactDisplay: "long",
    maximumSignificantDigits: n >= 1e6 ? 2 : 3,
  }).format(n);
}

/** "12th", "12e". */
export function ranked(rank: number, lang: StoryLang): string {
  if (lang === "fr") return rank === 1 ? "1er" : `${rank}e`;
  const teen = rank % 100 > 10 && rank % 100 < 14;
  const end = teen ? "th" : (["th", "st", "nd", "rd"][rank % 10] ?? "th");
  return `${rank}${end}`;
}

export function filmWords(of: FilmSubject): FilmWords {
  const { chronicle, script, lang, nameOf, me, winner } = of;
  const minutes = Math.max(1, Math.round(of.secondsAt(chronicle.until) / 60));
  const end = (): FilmWords["end"] => {
    const name = nameOf(me);
    const held =
      of.fellAt === null
        ? []
        : [
            translateText("film.end_held", {
              name,
              minutes: Math.max(1, Math.floor(of.secondsAt(of.fellAt) / 60)),
            }),
          ];
    const [battles, bombs, falls] = (["named", "bomb", "fall"] as const).map(
      (what) => countOf(chronicle, what),
    );
    const facts = [
      battles > 0 && translateText("film.end_battles", { n: battles }),
      bombs > 0 && translateText("film.end_bombs", { n: bombs }),
      falls > 0 && translateText("film.end_falls", { n: falls }),
    ]
      .filter((said) => said !== false)
      .join(" · ");
    const lines = (...said: string[]) => said.filter((line) => line !== "");
    if (winner !== 0) {
      const who = theCountry(nameOf(winner), lang);
      const { plural } = agreement(nameOf(winner), lang);
      const title = onTheMap(
        plural
          ? translateText("film.won_plural", { who })
          : translateText("film.won", { who }),
      );
      if (me === 0 || of.result === null) {
        return { title, lines: lines(...held, facts) };
      }
      const mine =
        winner === me
          ? translateText("film.end_won", { land: of.result.land, minutes })
          : translateText("film.end_mine", { name, ...of.result });
      return { title, lines: lines(mine, facts) };
    }
    if (me !== 0 && of.result === null) {
      return {
        title: onTheMap(translateText("film.fell", { name })),
        lines: lines(...held, facts),
      };
    }
    return {
      title: onTheMap(translateText("film.so_far")),
      lines: lines(facts),
    };
  };
  return {
    title: onTheMap(translateText("film.title")),
    under:
      me === 0
        ? translateText("film.under", { minutes })
        : translateText("film.under_name", { name: nameOf(me), minutes }),
    stars: script.stars.map((star) => starWords(star, of)),
    end: end(),
    clock: (tick) => renderClock(of.secondsAt(tick)),
    rank: (rank) => ranked(rank, lang),
    share: (part) => renderPercent(part * 100, part < 0.0095 ? 1 : 0),
    game: "SOVNATION",
    site: "jeu.munint.fr",
  };
}

function bombTitle(kind: BombKind, who: string | null): string {
  switch (kind) {
    case "atom":
      return who === null
        ? translateText("film.atom_nobody")
        : translateText("film.atom_on", { who });
    case "hydrogen":
      return who === null
        ? translateText("film.hydrogen_nobody")
        : translateText("film.hydrogen_on", { who });
    case "mirv":
      return who === null
        ? translateText("film.mirv_nobody")
        : translateText("film.mirv_on", { who });
  }
}

function starWords(
  { moment: m }: Star,
  { chronicle, lang, nameOf, placeOf, me }: FilmSubject,
): FilmWords["stars"][number] {
  const the = (id: number) => theCountry(nameOf(id), lang);
  switch (m.k) {
    case "battle": {
      const place = placeOf(m);
      const dead = (m.lostByAttacker + m.lostByDefender) / 10;
      const ships = m.shipsOfAttacker + m.shipsOfDefender;
      const sides = translateText("film.battle", {
        a: capital(the(m.attacker)),
        b: the(m.defender),
      });
      const cost =
        ships > 0 && (m.sea || dead < 1)
          ? translateText("film.ships", { n: ships })
          : translateText("film.dead", { n: many(dead, lang) });
      if (place === undefined) {
        return { title: sides, line: cost, map: null };
      }
      const [what, where] = battleLines(place, m.nth, lang);
      // Its name is on the map: under it, who fought and what it cost.
      return {
        title: sides,
        line: cost,
        map: [onTheMap(what), onTheMap(where)],
      };
    }
    case "bomb": {
      const first = chronicle.moments.find((o) => o.k === "bomb") === m;
      const on =
        m.by !== me && m.on.includes(me)
          ? me
          : (m.on.find((id) => id !== m.by) ?? 0);
      const by = translateText("film.bomb_by", {
        who: the(m.by),
        kind: m.kind,
      });
      const title = bombTitle(m.kind, on === 0 ? null : the(on));
      return {
        title:
          first && m.kind === "atom" ? translateText("film.first_atom") : title,
        line:
          first && m.kind === "atom" && on !== 0
            ? translateText("film.strikes", {
                a: capital(the(m.by)),
                b: the(on),
              })
            : by,
        map: null,
      };
    }
    case "fall": {
      const who = capital(the(m.who));
      const title = agreement(nameOf(m.who), lang).plural
        ? translateText("film.falls_plural", { who })
        : translateText("film.falls", { who });
      const line =
        m.by === 0
          ? ""
          : translateText(
              agreement(nameOf(m.by), lang).plural
                ? "film.last_land_plural"
                : "film.last_land",
              { who: capital(the(m.by)) },
            );
      return { title, line, map: null };
    }
    case "landing": {
      const near = placeOf({ place: m.place, sea: false });
      return {
        title: translateText("film.landing", {
          who: capital(the(m.by)),
          many: agreement(nameOf(m.by), lang).plural ? "yes" : "no",
          where: inCountry(nameOf(m.on), lang),
        }),
        line: near === undefined ? "" : capital(atPlace(near, m.far, lang)),
        map: null,
      };
    }
    default:
      return { title: "", line: "", map: null };
  }
}
