import { assetUrl } from "@sovnation/shared/AssetUrls";
import { GameEvent } from "@sovnation/shared/EventBus";
import { currentDa } from "../sovnation/Da";
import { DEFEAT, VICTORY } from "../sovnation/FinaleTimes";
import { AudioCategory } from "../UserSettings";

/**
 * SovNation's sounds, by name. They are made by scripts/sovnation/sound/
 * (its catalogue.py says what each one is for), which also decides how loud
 * each one is against the others: nothing here has a level.
 *
 * The idea they share is the map room. "ui" is the desk under the hand, with
 * one set for each art direction; "state" and "alert" are the country's small
 * orchestra; "order", "build", "war" and "world" are the field, heard from
 * above.
 */

/**
 * Mixer channel a cue plays on. "master" is the global trim and "music" is
 * owned by the playlists, so neither is ever a cue's channel.
 */
export type CueCategory = Exclude<AudioCategory, "master" | "music">;

interface Cue {
  channel: Exclude<CueCategory, "ambience">;
  /** Takes of the same sound, played in turn (files name-1, name-2…). */
  takes?: number;
  /**
   * Who gives way when a channel is full: 0 goes first (a shell among
   * shells), 2 is never cut by the others (a bomb, the end of the game).
   */
  weight?: 0 | 1 | 2;
  /** Whether the ear gets used to it: what may go on for an hour (guns,
   *  coins) sinks into the background as it does. */
  wears?: true;
  /**
   * Seconds before it may be heard again. An alert says that something has
   * begun: ten attacks in a minute are one alarm and ten lines on screen, not
   * ten alarms.
   */
  every?: number;
  /** Not worth hearing for that long after this one either. */
  under?: string;
  /** For that many seconds the stage is its own: the field and its places
   *  draw far back, and no alarm rings. */
  stage?: number;
}

const desk: Cue = { channel: "interface" };
const field: Cue = { channel: "effects" };
const minor: Cue = { channel: "effects", weight: 0 };
const major: Cue = { channel: "effects", weight: 2 };
const steady = (takes: number): Cue => ({
  channel: "effects",
  takes,
  weight: 0,
  wears: true,
});
/** What lives on the map: the first to give way. */
const small = (takes?: number): Cue => ({
  channel: "effects",
  weight: 0,
  ...(takes === undefined ? {} : { takes }),
});
const alert: Cue = { channel: "alerts" };
const alarm = (every: number): Cue => ({ channel: "alerts", weight: 2, every });
const news = (every: number): Cue => ({ channel: "alerts", every });

const CUES = {
  "ui/tap": desk,
  "ui/select": desk,
  "ui/open": desk,
  "ui/close": desk,
  "ui/on": desk,
  "ui/off": desk,
  "ui/tick": desk,
  "ui/refuse": desk,
  "ui/confirm": desk,
  "ui/end": desk,
  "ui/hover": desk,
  "ui/key": { ...desk, takes: 3 },
  "ui/scroll": desk,
  "ui/note": desk,
  "ui/done": desk,
  "ui/grab": desk,
  "ui/drop": desk,
  "ui/glide": desk,
  "ui/study": desk,
  "ui/study-off": desk,
  "ui/wheel-open": desk,
  "ui/wheel-few": desk,
  "ui/wheel-some": desk,
  "ui/wheel-many": desk,
  "ui/wheel-hover": desk,
  "ui/wheel-pick": desk,
  "ui/wheel-blocked": desk,
  "ui/wheel-close": desk,

  "state/game-start": major,
  "state/victory": major,
  "state/defeat": major,
  "state/victory-scene": { ...major, stage: VICTORY.opens },
  "state/defeat-scene": { ...major, stage: DEFEAT.opens },
  "state/nation-falls": major,
  "state/person-falls": major,
  "state/great-power": field,
  "state/alliance-asked": alert,
  "state/alliance-signed": alert,
  "state/alliance-refused": alert,
  "state/alliance-ending": alert,
  "state/alliance-over": alert,
  "state/betrayed": alarm(3),
  "state/peace-asked": alert,
  "state/peace-sent": field,
  "state/peace-signed": { channel: "alerts", weight: 2 },
  "state/peace-refused": alert,
  "state/peace-expired": alert,
  "state/peace-over": alarm(3),
  "state/message": news(3),
  "state/emoji": news(1.5),
  "state/gift-in": alert,
  "state/gift-out": field,
  "state/gold": steady(3),
  "state/embargo": alert,
  "state/embargo-end": alert,
  "state/battle-named": news(6),
  "state/battle-remembered": news(6),
  "state/ship-named": alert,
  "state/ship-mark": { channel: "effects", weight: 0, every: 1 },
  "state/ship-famous-lost": alert,
  "state/front-page": field,
  "state/pause": desk,
  "state/resume": desk,
  "state/count": { ...desk, takes: 2 },
  "state/truce-over": alert,

  "alert/skirmish": { ...news(12), under: "alert/attacked" },
  // How often a danger lights up is DangerWatch's to say: these only never
  // sound over themselves.
  "alert/attacked": alarm(3),
  "alert/landing": alarm(4),
  "alert/air-raid": alarm(4),
  "alert/airborne": alarm(4),
  "alert/salvo": alarm(4),
  "alert/nuclear-atom": alarm(5),
  "alert/nuclear-hydrogen": alarm(5),
  "alert/nuclear-mirv": alarm(5),
  "alert/carrier-near": news(5),
  "alert/blockade": news(5),
  "alert/bridge": alarm(4),
  "alert/mercenaries": alarm(4),
  "alert/notice": news(6),
  "alert/bad-news": news(6),

  "wonder/eiffel": field,
  "wonder/colosseum": field,
  "wonder/basil": field,
  "wonder/pyramids": field,
  "wonder/carthage": field,
  "wonder/djenne": field,
  "wonder/taj": field,
  "wonder/wall": field,
  "wonder/fuji": field,
  "wonder/sydney": field,
  "wonder/liberty": field,
  "wonder/chichen": field,
  "wonder/christ": field,
  "wonder/taken": field,
  "wonder/lost": field,

  "life/cow": small(2),
  "life/bellow": small(),
  "life/ewe": small(2),
  "life/goat": small(2),
  "life/horse": small(2),
  "life/donkey": small(),
  "life/graze": small(2),
  "life/fox": small(2),
  "life/grass": small(2),
  "life/elephant": small(),
  "life/lion": small(),
  "life/hops": small(2),
  "life/geese": small(2),
  "life/stork": small(),
  "life/whale": small(),
  "life/leap": small(2),
  "life/seal": small(),
  "life/gulls": small(),
  "life/ducks": small(2),
  "life/frogs": small(2),
  "life/fish": small(2),
  "life/deep": small(2),
  "life/wreck": small(2),
  "life/nets": small(2),
  "life/oil": small(),
  "life/yard": small(3),
  "life/crow": small(2),
  "life/memorial": small(),
  "life/whistle-america": small(),
  "life/whistle-europe": small(),
  "life/whistle-asia": small(),
  "life/whistle-steam": small(),
  "life/crossing": small(),

  "globe/rise": field,
  "globe/dive": field,
  "globe/notch": steady(3),

  "order/attack": { channel: "effects", takes: 3 },
  "order/expand": { channel: "effects", takes: 3, weight: 0 },
  "order/boat": field,
  "order/plane": field,
  "order/ships": field,
  "order/rally": field,
  "order/halt": field,
  "order/retreat": field,
  "order/spawn": field,
  "order/op-salvo": field,
  "order/op-bombers": field,
  "order/op-saturation": field,
  "order/op-landing": field,
  "order/op-assault": field,
  "order/airlift": field,
  "order/defend": field,
  "order/clash": { channel: "effects", takes: 3 },
  "order/target": field,
  "order/influence": field,
  "order/aim": minor,
  "order/repair": minor,

  "build/city": field,
  "build/farm": field,
  "build/port": field,
  "build/factory": field,
  "build/airport": field,
  "build/post": field,
  "build/sam": field,
  "build/silo": field,
  "build/battery": field,
  "build/station": field,
  "build/warship": field,
  "build/carrier": field,
  "build/submarine": field,
  "build/bomber": field,
  "build/oil": field,
  "build/gas": field,
  "build/gold": field,
  "build/grain": field,
  "build/uranium": field,
  "build/plantation": field,
  "build/fishery": field,
  "build/rare-earth": field,
  "build/lumber": field,
  "build/done": minor,
  "build/town": minor,
  "build/upgrade": field,
  "build/town-grows": field,
  "build/stage-2": field,
  "build/stage-3": field,
  "build/sell": field,
  "build/captured": field,
  "build/lost": field,
  "build/destroyed": field,
  "build/rubble": minor,
  "build/off": field,
  "build/on": field,
  "bridge/laid": field,
  "bridge/open": field,
  "bridge/shut": field,
  "bridge/reopen": field,
  "bridge/broken": field,
  "bridge/struck": field,
  "bridge/barred": field,
  "bridge/pulled": field,

  "ice/shatter": { channel: "effects", takes: 2 },
  "ice/hole": { channel: "effects", takes: 3, weight: 0 },
  "ice/step": steady(4),
  "ice/gives-way": field,
  "ice/caught": news(6),
  "ice/freed": news(6),
  "ice/joins": news(6),
  "ice/thaw": news(6),

  "influence/cyber-on": field,
  "influence/cyber-over": field,
  "influence/embargo-on": field,
  "influence/embargo-over": field,
  "influence/bounty-on": field,
  "influence/bounty-paid": alert,
  "influence/guerrilla-on": field,
  "influence/guerrilla-won": field,
  "influence/guerrilla-lost": field,
  "influence/mobilization-on": field,
  "influence/mobilization-over": field,
  "influence/mercenaries-land": field,
  "influence/mercenaries-leave": field,

  "war/omen-strike": minor,
  "war/omen-emp": minor,
  "war/omen-atom": field,
  "war/omen-hydrogen": major,
  "war/omen-mirv": major,
  "war/atom-hit": major,
  "war/hydrogen-hit": major,
  "war/mirv-opens": major,
  "war/mirv-lance": { channel: "effects", takes: 4, weight: 0 },
  "war/mirv-end": major,
  "war/strike-hit": { channel: "effects", takes: 3 },
  "war/emp-launch": { channel: "effects", takes: 2, weight: 0 },
  "war/emp-hit": { channel: "effects", takes: 2 },
  "war/emp-stopped": { channel: "effects", takes: 2 },
  "war/atom-launch": field,
  "war/hydrogen-launch": major,
  "war/mirv-launch": major,
  "war/sam-launch": { channel: "effects", takes: 2, weight: 0 },
  "war/intercept": { channel: "effects", takes: 2 },
  "war/sea-launch": { channel: "effects", takes: 2 },
  "war/bomb-stick": { channel: "effects", takes: 2 },
  "war/warning-shot": { channel: "effects", takes: 2 },
  "war/prize": field,
  "war/shell": steady(4),
  "war/shell-hit": steady(3),
  "war/battery-shell": steady(2),
  "war/ship-sinks": { channel: "effects", takes: 2 },
  "war/warship-lost": { channel: "effects", takes: 2 },
  "war/sub-lost": field,
  "war/carrier-lost": major,
  "war/ship-hit": steady(2),
  "war/surface": minor,
  "war/dive": minor,
  "war/beach": field,
  "war/landing": { channel: "effects", takes: 2 },
  "war/jet-off": { channel: "effects", takes: 2, weight: 0 },
  "war/catapult": { channel: "effects", takes: 2, weight: 0 },
  "war/gun-burst": steady(3),
  "war/bomber-off": field,
  "war/plane-falls": { channel: "effects", takes: 2 },
  "war/bomber-falls": { channel: "effects", takes: 2 },
  "war/paradrop": field,
  "war/airdrop": field,

  "world/news": news(6),
  "world/good-news": alert,
  "world/over": { channel: "alerts", weight: 0, every: 10 },
  "world/pirates": field,
  "world/sea-storm": field,
  "world/hurricane": field,
  "world/tsunami": field,
  "world/flood": field,
  "world/earthquake": field,
  "world/volcano": field,
  "world/forest-fire": field,
  "world/heatwave": field,
  "world/drought": field,
  "world/sandstorm": field,
  "world/great-cold": field,
  "world/sea-ice": field,
  "world/locusts": field,
  "world/epidemic": field,
  "world/strike": field,
  "world/coup": field,
  "world/crash": field,
  "world/boom": field,
  "world/deposit": field,
  "world/harvest": news(6),
  "world/monsoon": news(6),
  "world/monsoon-ends": news(6),
  "world/spring": minor,
  "world/summer": minor,
  "world/autumn": minor,
  "world/winter": minor,
  "world/thunder": { channel: "effects", takes: 3, weight: 0 },
  "world/fireworks": { channel: "effects", takes: 2, weight: 0 },
} as const satisfies Record<string, Cue>;

export type SoundEffect = keyof typeof CUES;

export const SOUND_EFFECTS = Object.keys(CUES) as SoundEffect[];

/** How one playing of a cue differs from another. */
export interface CueOptions {
  /** 0–1, under the channel's level: how near it is (sound/Ear.ts). */
  gain?: number;
  /** -1 left … 1 right. */
  pan?: number;
  /** Seconds to skip, for a sound that has to end with something. */
  from?: number;
  /** 0–1: how much the distance muffles it. */
  far?: number;
  /** It happens between others: two of them at most, behind all the rest. */
  others?: true;
}

/** Heard within seconds of a page or of a game opening, and all the time
 *  after: worth having ready before the first one. */
export const DESK_CUES = SOUND_EFFECTS.filter((c) => c.startsWith("ui/"));
export const GAME_CUES: readonly SoundEffect[] = [
  "order/spawn",
  "order/expand",
  "order/attack",
  "order/aim",
  "state/game-start",
  "state/gold",
  "alert/attacked",
  "globe/rise",
];

/** Every file a cue may play, now that the art direction is `da`. */
export function cueFiles(name: SoundEffect, da = currentDa()): string[] {
  const cue: Cue = CUES[name];
  const path = name.startsWith("ui/") ? name.replace("ui/", `ui/${da}/`) : name;
  const files =
    cue.takes === undefined
      ? [path]
      : Array.from({ length: cue.takes }, (_, i) => `${path}-${i + 1}`);
  return files.map((f) => assetUrl(`sounds/sov/${f}.mp3`));
}

/** Milliseconds before a cue may be heard again. */
export function cueRest(name: SoundEffect): number {
  return ((CUES[name] as Cue).every ?? 0) * 1000;
}

/** The cue that makes this one needless for a while. */
export function cueUnder(name: SoundEffect): SoundEffect | undefined {
  return (CUES[name] as Cue).under as SoundEffect | undefined;
}

export function cueWears(name: SoundEffect): boolean {
  return (CUES[name] as Cue).wears === true;
}

/** Milliseconds this cue has the stage for itself, 0 for nearly all. */
export function cueStage(name: SoundEffect): number {
  return ((CUES[name] as Cue).stage ?? 0) * 1000;
}

export function cueWeight(name: SoundEffect): number {
  return (CUES[name] as Cue).weight ?? 1;
}

/** Channel of a cue. A pure function of the name — call sites never choose. */
export function categoryOf(
  name: SoundEffect,
): Exclude<CueCategory, "ambience"> {
  return CUES[name].channel;
}

export class PlaySoundEffectEvent implements GameEvent {
  constructor(
    public readonly effect: SoundEffect,
    public readonly options?: CueOptions,
  ) {}
}

/**
 * What answers the player's own hand: a paused game still does. All the rest
 * is what happens in it.
 */
export function answersHand(name: SoundEffect): boolean {
  return (
    categoryOf(name) === "interface" ||
    /^(order|globe)\//.test(name) ||
    name === "state/front-page"
  );
}

/** The game stands still, or goes on (PauseSoundController). */
export class GameStillEvent implements GameEvent {
  constructor(
    public readonly still: boolean,
    /** The game says so itself: until then it was only asked for, and a tick
     *  or two may still come. */
    public readonly settled: boolean,
  ) {}
}

/* ------------------------------------------------------------------ beds */

interface Bed {
  channel: CueCategory;
  /** Seconds in one round of the loop. */
  round: number;
  /** Seconds it takes to follow a new level. */
  follow: number;
}

const place = (round: number): Bed => ({
  channel: "ambience",
  round,
  follow: 0.5,
});
const front: Omit<Bed, "round"> = { channel: "effects", follow: 0.6 };
const march: Bed = { channel: "effects", round: 4, follow: 0.12 };

/** Sounds that last: they loop, and only their level moves (sound/Beds.ts). */
const BEDS = {
  "amb/sky": place(17),
  "amb/space": place(18),
  "amb/sea": place(24),
  "amb/land": place(24),
  "amb/desert": place(17),
  "amb/cold": place(17),
  "amb/jungle": place(24),
  "amb/savanna": place(24),
  "amb/south": place(24),
  "amb/rain": place(22),
  "amb/storm": place(22),
  "amb/flood": place(16),
  "amb/night": place(26),
  "amb/night-south": place(26),
  "amb/night-savanna": place(26),
  "amb/night-jungle": place(26),
  "amb/night-desert": place(26),
  "amb/night-cold": place(26),
  "amb/night-sea": place(26),
  "amb/night-city": place(26),
  "amb/city": place(20),
  "amb/factory": place(20),
  "amb/train": place(14),
  "amb/port": place(24),
  "amb/fishery": place(22),
  "amb/ship": place(18),
  "amb/deep": place(18),
  "amb/plane": place(14),
  "amb/jet": place(14),
  "amb/airport": place(22),
  "amb/farm": place(24),
  "amb/grain": place(22),
  "amb/plantation": place(22),
  "amb/silo": place(14),
  "amb/radar": place(14),
  "amb/pump": place(14),
  "amb/gas": place(18),
  "amb/mine": place(18),
  "amb/quarry": place(18),
  "amb/uranium": place(18),
  "amb/forest": place(24),
  "amb/woods": place(28),
  "amb/falls": place(16),
  "amb/river": place(24),
  "amb/volcano": place(18),
  "amb/spring": place(18),
  "amb/reef": place(18),
  "amb/village": place(24),
  "amb/works": place(18),
  "amb/post": place(18),
  "amb/battery": place(22),
  "amb/bridge": place(20),
  "amb/snow": place(18),
  "amb/aurora": place(18),
  "amb/locusts": place(16),
  "war/front-advance": { ...front, round: 9.3 },
  "war/front-skirmish": { ...front, round: 12 },
  "war/front-battle": { ...front, round: 13 },
  "war/front-furnace": { ...front, round: 14 },
  "war/front-breakthrough": { ...front, round: 11 },
  "war/front-siege": { ...front, round: 14 },
  "war/burning": { ...front, round: 12 },
  "bridge/crossed": { ...front, round: 9.6 },
  "ice/opened": { ...front, round: 11 },
  "influence/guerrilla": { ...front, round: 13 },
  "order/march-few": march,
  "order/march-many": march,
} as const satisfies Record<string, Bed>;

export type BedName = keyof typeof BEDS;

export const BED_NAMES = Object.keys(BEDS) as BedName[];

export function bed(name: BedName): Bed {
  return BEDS[name];
}

export function bedFile(name: BedName): string {
  return assetUrl(`sounds/sov/${name}.mp3`);
}

/* ----------------------------------------------------------------- music */

/** What the game's music goes with: peace, or a war worth the name. */
export type MusicMood = "calm" | "war";

export const MENU_TRACK = "sounds/sov/music/menu.mp3";

/** The film of a game: twelve bars of 2.5 s for the map, then a last chord of
 *  5 s. A plain file, so that it can be put whole in a saved video. */
export const FILM_TRACK = "sounds/sov/music/film.mp3";

export const GAME_TRACKS: Record<MusicMood, readonly string[]> = {
  calm: [
    "sounds/sov/music/borders.mp3",
    "sounds/sov/music/chancery.mp3",
    "sounds/sov/music/open-sea.mp3",
  ],
  war: ["sounds/sov/music/staff.mp3", "sounds/sov/music/long-front.mp3"],
};

export class SetMusicMoodEvent implements GameEvent {
  constructor(public readonly mood: MusicMood) {}
}
