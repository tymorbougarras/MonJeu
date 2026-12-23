import {
  YEAR_START_TICK,
  YEAR_TICKS,
} from "@sovnation/engine-lib/game/Seasons";
import { WONDERS } from "@sovnation/engine-lib/game/Wonders";
import { renderPercent, translateText } from "../../Utils";
import {
  type BattleMoment,
  type BombMoment,
  type Chronicle,
  countOf,
  type DisasterMoment,
  type Hero,
  type Moment,
} from "../Chronicle";
import {
  agreement,
  capital,
  inCountry,
  ofCountry,
  theCountry,
} from "../Countries";
import type { FilmWords } from "../film/FilmPainter";
import { burns, type FilmScript, type Star } from "../film/FilmScript";
import { many, ranked } from "../film/FilmWords";
import { atPlace, battleName, type Place, type StoryLang } from "../Places";
import { shipLabel } from "../ShipNames";

/**
 * What the front page says of a game: its headline, its photograph, its
 * stories, the figures, the world as it stands. All of it comes from the
 * chronicle and the map; a game with little to tell has a page with less.
 */

export interface PageStory {
  kind:
    | "battle"
    | "bomb"
    | "landing"
    | "disaster"
    | "secret"
    | "fall"
    | "ship"
    | "wonder"
    | "betrayal"
    | "peace";
  /** "Bataille", "En mer". */
  label: string;
  title: string;
  text: string;
  mine: boolean;
  weight: number;
}

export interface PageCountry {
  id: number;
  rank: number;
  name: string;
  /** 0..1 of the land there is to hold. */
  share: number;
  said: string;
  mine: boolean;
}

export interface FrontPage {
  name: string;
  /** "N° 55", "décembre de l'an 3", "55 minutes de guerre". */
  number: string;
  date: string;
  length: string;
  special: string;
  headline: string;
  deck: string;
  /** The great moment of the photograph; null: the world as it stands. */
  star: Star | null;
  caption: { title: string; line: string };
  stories: PageStory[];
  figures: { value: string; label: string }[];
  figuresTitle: string;
  world: PageCountry[];
  worldTitle: string;
  site: string;
}

export interface PageSubject {
  chronicle: Chronicle;
  script: FilmScript;
  /** The film's words: the photograph is one of its great moments. */
  words: Pick<FilmWords, "stars" | "site">;
  lang: StoryLang;
  nameOf: (id: number) => string;
  placeOf: (m: { place: string | null; sea: boolean }) => Place | undefined;
  secondsAt: (tick: number) => number;
  me: number;
  winner: number;
  /** Ticks since the game began, for its calendar. */
  ticks: number;
  /** The player's rank and part of the land, null once they have fallen. */
  result: { rank: number; share: number } | null;
  /** Who is alive and holds what, the greatest first. */
  world: { id: number; share: number }[];
  /** The most each country ever held, 0..1. */
  peaks: ReadonlyMap<number, number>;
}

const MOST_STORIES = 4;
/** With two stories one over the other, there is room for more. */
const MOST_COUNTRIES = { few: 5, many: 7 } as const;
const MOST_FIGURES = 5;
/** Cells of the land log: less than this and the front did not move. */
const MOVED = 4;

type Said = Record<string, string | number>;

/** The sentences a country is the subject of. */
class Writer {
  constructor(readonly of: PageSubject) {}

  the(id: number): string {
    return theCountry(this.of.nameOf(id), this.of.lang);
  }

  /** "La France", for the head of a sentence. */
  The(id: number): string {
    return capital(this.the(id));
  }

  from(id: number): string {
    return ofCountry(this.of.nameOf(id), this.of.lang);
  }

  /** "yes" for the United States, the Netherlands. */
  many(id: number): "yes" | "no" {
    return agreement(this.of.nameOf(id), this.of.lang).plural ? "yes" : "no";
  }

  minute(tick: number): number {
    return Math.floor(this.of.secondsAt(tick) / 60) + 1;
  }

  /** "15e minute". */
  when(tick: number): string {
    return translateText("front_page.when", { n: this.minute(tick) });
  }

  share(part: number): string {
    return renderPercent(part * 100, part < 0.0095 ? 1 : 0);
  }

  isMe(...ids: number[]): boolean {
    return this.of.me !== 0 && ids.includes(this.of.me);
  }
}

const joined = (...said: string[]) => said.filter((s) => s !== "").join(" ");

export function frontPage(of: PageSubject): FrontPage {
  const w = new Writer(of);
  const { chronicle, lang, script, words } = of;
  const minutes = Math.max(1, Math.round(of.secondsAt(chronicle.until) / 60));
  const star = photographed(script.stars);
  const isOver = of.winner !== 0 || (of.me !== 0 && of.result === null);
  const told = stories(w, star?.moment ?? null);
  const day = of.ticks + YEAR_START_TICK;
  const month = new Date(
    2001,
    Math.floor(((day % YEAR_TICKS) / YEAR_TICKS) * 12),
    15,
  );
  return {
    name: translateText("front_page.name"),
    number: translateText("front_page.number", { n: minutes }),
    date: translateText("front_page.date", {
      month: new Intl.DateTimeFormat(lang, { month: "long" }).format(month),
      year: Math.floor(day / YEAR_TICKS) + 1,
    }),
    length: translateText("front_page.length", { n: minutes }),
    special: isOver
      ? translateText("front_page.special")
      : translateText("front_page.latest"),
    ...lead(w, minutes),
    star,
    caption: caption(
      w,
      star,
      words.stars[star ? script.stars.indexOf(star) : -1],
    ),
    stories: told,
    figures: figures(of),
    figuresTitle: translateText("front_page.figures"),
    world: world(w, told.length > 2 ? MOST_COUNTRIES.many : MOST_COUNTRIES.few),
    worldTitle: translateText("front_page.world"),
    site: words.site,
  };
}

/** The greatest of the film: the player's own first. */
function photographed(stars: readonly Star[]): Star | null {
  let best: Star | null = null;
  for (const s of stars) {
    if (!burns(s.moment)) continue;
    if (best === null || s.weight > best.weight) best = s;
  }
  return best;
}

// ------------------------------------------------------------ the headline

function lead(
  w: Writer,
  minutes: number,
): Pick<FrontPage, "headline" | "deck"> {
  const { me, winner, result, world: all, chronicle, lang } = w.of;
  const I = { name: w.The(me), many: w.many(me) };
  const mine: Said =
    result === null
      ? I
      : {
          ...I,
          rank: ranked(result.rank, lang),
          land: w.share(result.share),
          minutes,
        };
  const fell = chronicle.moments.find((m) => m.k === "fall" && m.who === me);
  if (winner !== 0 && winner === me && result !== null) {
    const rival = all.find((c) => c.id !== me);
    return {
      headline: translateText("front_page.won", I),
      deck: joined(
        translateText("front_page.won_deck", mine),
        rival === undefined
          ? ""
          : translateText("front_page.won_rival", {
              who: w.the(rival.id),
              many: w.many(rival.id),
              share: w.share(rival.share),
            }),
      ),
    };
  }
  const held =
    fell === undefined
      ? ""
      : translateText("front_page.held", {
          ...I,
          n: Math.max(1, w.minute(fell.t) - 1),
        });
  if (winner !== 0) {
    return {
      headline: translateText("front_page.other_won", {
        who: w.The(winner),
        many: w.many(winner),
      }),
      deck:
        me === 0
          ? ""
          : result === null
            ? held
            : translateText("front_page.finished", mine),
    };
  }
  if (me !== 0 && result === null) {
    const by = fell?.k === "fall" ? fell.by : 0;
    return {
      headline: translateText("front_page.fell", { of: w.from(me) }),
      deck: joined(
        held,
        fell === undefined || by === 0
          ? ""
          : translateText("front_page.fell_by", {
              who: w.The(by),
              many: w.many(by),
            }),
      ),
    };
  }
  const first = all[0];
  if (first === undefined) {
    return { headline: translateText("front_page.at_war"), deck: "" };
  }
  if (first.id === me) {
    return {
      headline: translateText("front_page.leads", I),
      deck: translateText("front_page.leads_deck", mine),
    };
  }
  return {
    headline: translateText("front_page.at_war"),
    deck: joined(
      translateText("front_page.first", {
        who: w.The(first.id),
        many: w.many(first.id),
        share: w.share(first.share),
      }),
      me === 0 ? "" : translateText("front_page.mine", mine),
    ),
  };
}

function caption(
  w: Writer,
  star: Star | null,
  said: FilmWords["stars"][number] | undefined,
): FrontPage["caption"] {
  if (star === null || said === undefined) {
    return {
      title: translateText("front_page.world_seen"),
      // The page has a ring there.
      line:
        w.of.me !== 0 && w.of.result === null
          ? translateText("front_page.lost_land", {
              name: w.the(w.of.me),
              many: w.many(w.of.me),
            })
          : "",
    };
  }
  const m = star.moment;
  const place = m.k === "battle" ? w.of.placeOf(m) : undefined;
  const when = capital(w.when(m.k === "battle" ? m.named! : m.t));
  if (m.k !== "battle" || place === undefined) {
    return { title: said.title, line: `${when}. ${said.line}.` };
  }
  return {
    title: battleName(place, m.nth, w.of.lang),
    line: joined(`${when}. ${said.title}. ${said.line}.`, crossed(m)),
  };
}

/** How its soldiers got over the water, when they did on foot. */
function crossed({ way }: BattleMoment): string {
  switch (way) {
    case "bridge":
      return translateText("front_page.battle_bridge");
    case "ice":
      return translateText("front_page.battle_ice");
    case "river":
      return translateText("front_page.battle_river");
    case undefined:
      return "";
  }
}

// ------------------------------------------------------------- the stories

function stories(w: Writer, shown: Moment | null): PageStory[] {
  const all = [
    ...battles(w, shown),
    ...bombs(w, shown),
    ...landings(w),
    ...disasters(w),
    ...secrets(w),
    ...falls(w),
    ...ships(w),
    ...wonders(w),
    ...treaties(w),
  ].sort((a, b) => b.weight - a.weight);
  const kept: PageStory[] = [];
  const told = new Map<string, number>();
  for (const s of all) {
    if (kept.length === MOST_STORIES) break;
    const n = told.get(s.kind) ?? 0;
    // Two battles at most; of the rest, the greatest.
    if (n >= (s.kind === "battle" ? 2 : 1)) continue;
    told.set(s.kind, n + 1);
    kept.push(s);
  }
  return kept;
}

function* battles(w: Writer, shown: Moment | null): Generator<PageStory> {
  const { chronicle, placeOf, lang } = w.of;
  for (const m of chronicle.moments) {
    if (m.k !== "battle" || m.named === null || m === shown) continue;
    const place = placeOf(m);
    if (place === undefined) continue;
    const mine = w.isMe(m.attacker, m.defender);
    const dead = (m.lostByAttacker + m.lostByDefender) / 10;
    const ships = m.shipsOfAttacker + m.shipsOfDefender;
    const both: Said = {
      a: w.The(m.attacker),
      b: w.the(m.defender),
      many: w.many(m.attacker),
      when: w.when(m.t),
    };
    const isAtSea = ships > 0 && (m.sea || dead < 1);
    const end = isAtSea
      ? translateText("front_page.battle_sunk", { n: ships })
      : joined(
          translateText("front_page.battle_dead", {
            soldiers: soldiers(dead, lang),
          }),
          m.gained >= MOVED
            ? translateText("front_page.battle_won", {
                who: w.The(m.attacker),
                many: w.many(m.attacker),
              })
            : m.gained <= -MOVED
              ? translateText("front_page.battle_lost", {
                  who: w.The(m.defender),
                  many: w.many(m.defender),
                })
              : translateText("front_page.battle_even"),
        );
    yield {
      kind: "battle",
      label: translateText("front_page.label_battle"),
      title: battleName(place, m.nth, lang),
      text: joined(translateText("front_page.battle", both), crossed(m), end),
      mine,
      weight: 2 + Math.min(3, m.weight / 2) + (mine ? 2.5 : 0),
    };
  }
}

/** "2,1 millions de soldats", "840 soldats". */
function soldiers(n: number, lang: StoryLang): string {
  return translateText("front_page.soldiers", {
    n: many(n, lang),
    millions: n >= 1e6 ? "yes" : "no",
  });
}

function* bombs(w: Writer, shown: Moment | null): Generator<PageStory> {
  const all = w.of.chronicle.moments.filter(
    (m): m is BombMoment => m.k === "bomb",
  );
  for (const [i, m] of all.entries()) {
    if (m === shown) continue;
    const isFirst = i === 0 && m.kind === "atom";
    if (m.kind === "atom" && !isFirst) continue;
    const mine = w.isMe(m.by, ...m.on);
    const on = w.isMe(...m.on)
      ? w.of.me
      : (m.on.find((id) => id !== m.by) ?? 0);
    const who: Said = {
      a: w.The(m.by),
      b: on === 0 ? "" : w.the(on),
      many: w.many(m.by),
      when: w.when(m.t),
      on: on === 0 ? "no" : "yes",
    };
    const after = all.length - 1 - i;
    yield {
      kind: "bomb",
      label: translateText("front_page.label_bomb"),
      title: isFirst
        ? translateText("film.first_atom")
        : m.kind === "hydrogen"
          ? translateText("front_page.hydrogen")
          : translateText("front_page.mirv"),
      text: joined(
        m.kind === "mirv"
          ? translateText("front_page.mirv_text", {
              ...who,
              n: m.warheads ?? 1,
            })
          : translateText("front_page.bomb_text", who),
        isFirst && after > 0
          ? translateText("front_page.bombs_after", { n: after })
          : "",
      ),
      mine,
      weight: { atom: 3.2, hydrogen: 4, mirv: 6 }[m.kind] + (mine ? 1.8 : 0),
    };
  }
}

function* landings(w: Writer): Generator<PageStory> {
  const { chronicle, lang, nameOf, placeOf } = w.of;
  for (const m of chronicle.moments) {
    if (m.k !== "landing") continue;
    const near = placeOf({ place: m.place, sea: false });
    const mine = w.isMe(m.by, m.on);
    yield {
      kind: "landing",
      label: translateText("front_page.label_landing"),
      title: translateText("front_page.landing", {
        where:
          near === undefined
            ? inCountry(nameOf(m.on), lang)
            : atPlace(near, m.far, lang),
      }),
      text: translateText("front_page.landing_text", {
        who: w.The(m.by),
        many: w.many(m.by),
        where: inCountry(nameOf(m.on), lang),
        when: w.when(m.t),
      }),
      mine,
      weight: 2.4 + (mine ? 2.4 : 0),
    };
  }
}

/** The title and the sentence of each: whole keys, that the tests of the
 *  language files find. */
const DISASTER: Record<DisasterMoment["what"], [title: string, text: string]> =
  {
    drought: ["front_page.drought", "front_page.drought_text"],
    flood: ["front_page.flood", "front_page.flood_text"],
    fire: ["front_page.fire", "front_page.fire_text"],
    locusts: ["front_page.locusts", "front_page.locusts_text"],
    quake: ["front_page.quake", "front_page.quake_text"],
    tsunami: ["front_page.tsunami", "front_page.tsunami_text"],
  };

function* disasters(w: Writer): Generator<PageStory> {
  for (const m of w.of.chronicle.moments) {
    if (m.k !== "disaster") continue;
    const mine = w.isMe(m.on);
    const [title, text] = DISASTER[m.what];
    yield {
      kind: "disaster",
      label: translateText("front_page.label_disaster"),
      title: translateText(title),
      text: translateText(text, {
        n: m.lost,
        of: w.from(m.on),
        when: w.when(m.t),
      }),
      mine,
      weight: 1.2 + Math.min(1.5, m.lost / 4) + (mine ? 1.8 : 0),
    };
  }
}

function* secrets(w: Writer): Generator<PageStory> {
  for (const m of w.of.chronicle.moments) {
    if (m.k !== "secret") continue;
    const mine = w.isMe(m.on, m.by ?? 0);
    const said: Said = {
      who: w.the(m.on),
      of: w.from(m.on),
      n: m.n ?? 0,
      when: w.when(m.t),
      loser: w.from(m.on),
      winner: w.from(m.by ?? 0),
    };
    const [title, text, weight] = {
      cyberattack: ["front_page.cyberattack", "front_page.cyberattack_text", 2],
      embargo: ["front_page.embargo", "front_page.embargo_text", 1.6],
      bounty: ["front_page.bounty", "front_page.bounty_text", 1.8],
      guerrilla: ["front_page.guerrilla", "front_page.guerrilla_text", 1.8],
    }[m.what] as [string, string, number];
    yield {
      kind: "secret",
      label: translateText("front_page.label_secret"),
      title: translateText(title),
      text: translateText(text, said),
      mine,
      weight: weight + (mine ? 1.5 : 0),
    };
  }
}

function* falls(w: Writer): Generator<PageStory> {
  const { chronicle, me, peaks } = w.of;
  for (const m of chronicle.moments) {
    // The player's own is the headline.
    if (m.k !== "fall" || m.who === me) continue;
    const peak = peaks.get(m.who) ?? 0;
    const mine = w.isMe(m.by);
    if (peak < 0.005 && !mine) continue;
    yield {
      kind: "fall",
      label: translateText("front_page.label_fall"),
      title: translateText("front_page.gone", {
        who: w.The(m.who),
        many: w.many(m.who),
      }),
      text: joined(
        translateText("front_page.gone_peak", { share: w.share(peak) }),
        m.by === 0
          ? translateText("front_page.gone_when", { when: w.when(m.t) })
          : translateText("front_page.gone_by", {
              who: w.The(m.by),
              many: w.many(m.by),
              when: w.when(m.t),
            }),
      ),
      mine,
      weight: 1 + Math.min(2.5, peak * 25) + (mine ? 1.5 : 0),
    };
  }
}

const UNIT: Record<Hero["what"], string> = {
  warship: "unit_type.warship",
  carrier: "unit_type.aircraft_carrier",
  submarine: "unit_type.submarine",
  transport: "unit_type.boat",
};

function* ships(w: Writer): Generator<PageStory> {
  const { chronicle, lang } = w.of;
  for (const h of chronicle.heroes) {
    if (h.name === null) continue;
    const mine = w.isMe(h.of);
    const n = h.sunk + h.transports;
    const board: Said = {
      unit: translateText(UNIT[h.what]).toLocaleLowerCase(),
      of: w.from(h.of),
      n,
    };
    yield {
      kind: "ship",
      label: translateText("front_page.label_ship"),
      title: shipLabel(h.name, lang),
      text: joined(
        translateText("front_page.ship", board),
        h.lost === null
          ? translateText("front_page.ship_sails")
          : translateText("front_page.ship_lost", { when: w.when(h.lost) }),
      ),
      mine,
      weight: 2.5 + Math.min(2, n / 6) + (mine ? 2.5 : 0),
    };
  }
}

function* wonders(w: Writer): Generator<PageStory> {
  // The last word on each: what was taken back since is no news.
  const last = new Map<number, Extract<Moment, { k: "wonder" }>>();
  for (const m of w.of.chronicle.moments) {
    if (m.k === "wonder") last.set(m.wonder, m);
  }
  for (const m of last.values()) {
    const wonder = WONDERS[m.wonder];
    if (wonder === undefined || m.to === 0) continue;
    const name = translateText(`wonder.name.${wonder.key}`);
    const mine = w.isMe(m.to, m.from);
    yield {
      kind: "wonder",
      label: translateText("front_page.label_wonder"),
      title: capital(name),
      text: translateText("front_page.wonder", {
        who: w.The(m.to),
        many: w.many(m.to),
        when: w.when(m.t),
        from: m.from === 0 ? "no" : "yes",
        loser: m.from === 0 ? "" : w.from(m.from),
      }),
      mine,
      weight: 2 + (mine ? 2 : 0) + m.t / 1e7,
    };
  }
}

function* treaties(w: Writer): Generator<PageStory> {
  for (const m of w.of.chronicle.moments) {
    if (m.k !== "betrayal" && m.k !== "peace") continue;
    if (!w.isMe(m.a, m.b)) continue;
    const both: Said = {
      a: w.The(m.a),
      b: w.the(m.b),
      many: w.many(m.a),
      when: w.when(m.t),
    };
    yield m.k === "peace"
      ? {
          kind: "peace",
          label: translateText("front_page.label_peace"),
          title: translateText("front_page.peace"),
          text: translateText("front_page.peace_text", both),
          mine: true,
          weight: 2.4,
        }
      : {
          kind: "betrayal",
          label: translateText("front_page.label_betrayal"),
          title: translateText("front_page.betrayal", {
            who: w.The(m.a),
            of: w.from(m.a),
          }),
          text: translateText("front_page.betrayal_text", both),
          mine: true,
          weight: 3.4,
        };
  }
}

// ------------------------------------------------------------- the figures

function figures({ chronicle: c, lang }: PageSubject): FrontPage["figures"] {
  const lost = c.dead.reduce((n, [, men]) => n + men, 0) / 10;
  const n = {
    battles: countOf(c, "named"),
    bombs: countOf(c, "bomb"),
    cities: countOf(c, "city"),
    ships: countOf(c, "ship"),
    falls: countOf(c, "fall"),
  };
  const said: [n: number, label: string][] = [
    [lost, translateText("front_page.n_soldiers", { n: Math.floor(lost) })],
    [n.battles, translateText("front_page.n_battles", { n: n.battles })],
    [n.bombs, translateText("front_page.n_bombs", { n: n.bombs })],
    [n.cities, translateText("front_page.n_cities", { n: n.cities })],
    [n.ships, translateText("front_page.n_ships", { n: n.ships })],
    [n.falls, translateText("front_page.n_falls", { n: n.falls })],
  ];
  return said
    .filter(([n]) => n >= 1)
    .slice(0, MOST_FIGURES)
    .map(([n, label]) => ({ value: many(n, lang), label }));
}

function world(w: Writer, most: number): PageCountry[] {
  const all = w.of.world.map((c, i): PageCountry => {
    const name = w.of.nameOf(c.id);
    return {
      ...c,
      rank: i + 1,
      name,
      said: w.share(c.share),
      mine: w.isMe(c.id),
    };
  });
  const top = all.slice(0, most);
  const mine = all.find((c) => c.mine);
  if (mine !== undefined && !top.includes(mine)) top[top.length - 1] = mine;
  return top;
}
