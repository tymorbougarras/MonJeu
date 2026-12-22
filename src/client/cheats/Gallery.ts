import type { Place } from "../controllers/AmbienceController";
import { CARRIES, SIZE } from "../controllers/SoundEffectController";
import type { DangerKind } from "../hud/danger/DangerArt";
import type { AlertFrame } from "../hud/layers/AlertFrame";
import type { SceneName } from "../render/gl/effects/scenes";
import type { CalledSky } from "../render/gl/sky/Called";
import { setBed } from "../sound/CuePlayer";
import { Ear } from "../sound/Ear";
import {
  type BedName,
  PlaySoundEffectEvent,
  type SoundEffect,
} from "../sound/Sounds";
import { finalePlays, onStage, playFinale } from "../sovnation/Finale";
import { FrameCountryEvent } from "../TransformHandler";
import { formatPercentage, renderDuration, translateText } from "../Utils";
import type { CheatDesk } from "./CheatDesk";

export type AlertShow = `alert_${DangerKind}`;
export type SkyShow = `sky_${CalledSky}`;
/** Anything the gallery plays: an effect on the map, weather over it, or a
 *  danger signal. */
export type Show = SceneName | SkyShow | AlertShow;

export function isSky(show: Show): show is SkyShow {
  return show.startsWith("sky_");
}

/**
 * The gallery, shelf by shelf, each effect with the sound the game gives it
 * (null for the fronts, whose sound lasts: BED_OF, for the weather, heard as
 * all weather is, and for what has no sound of its own yet).
 */
export const GALLERY: readonly {
  key: string;
  shows: readonly (readonly [SceneName | SkyShow, SoundEffect | null])[];
}[] = [
  {
    key: "bombs",
    shows: [
      ["atom", "war/atom-hit"],
      ["hydrogen", "war/hydrogen-hit"],
      ["mirv_opens", "war/mirv-opens"],
      ["mirv_lance", "war/mirv-lance"],
      ["mirv_end", "war/mirv-end"],
      ["strike", "war/strike-hit"],
      ["bomb_stick", "war/bomb-stick"],
      ["emp_hit", "war/emp-hit"],
      ["omen_atom", "war/omen-atom"],
      ["omen_hydrogen", "war/omen-hydrogen"],
      ["omen_mirv", "war/omen-mirv"],
      ["omen_strike", "war/omen-strike"],
      ["omen_emp", "war/omen-emp"],
      ["silo_launch", "war/atom-launch"],
      ["silo_launch_big", "war/hydrogen-launch"],
      ["emp_launch", "war/emp-launch"],
      ["sam_launch", "war/sam-launch"],
      ["shot_down", "war/intercept"],
      ["emp_stopped", "war/emp-stopped"],
    ],
  },
  {
    key: "front",
    shows: [
      ["front_advance", null],
      ["front_skirmish", null],
      ["front_battle", null],
      ["front_breakthrough", null],
      ["front_furnace", null],
      ["front_siege", null],
    ],
  },
  {
    key: "sea",
    shows: [
      ["ship_launched", "build/warship"],
      ["cannon", "war/shell"],
      ["shell_hit", "war/shell-hit"],
      ["sea_launch", "war/sea-launch"],
      ["surfaces", "war/surface"],
      ["dives", "war/dive"],
      ["boarded", "build/captured"],
      ["beach", "war/beach"],
      ["warship_lost", "war/warship-lost"],
      ["submarine_lost", "war/sub-lost"],
      ["carrier_lost", "war/carrier-lost"],
      ["trade_lost", "war/ship-sinks"],
      ["ice_shatters", null],
      ["bridge_snaps", "bridge/broken"],
    ],
  },
  {
    key: "air",
    shows: [
      ["take_off", "war/bomber-off"],
      ["catapult", "war/catapult"],
      ["dogfight", "war/gun-burst"],
      ["paradrop", "war/paradrop"],
      ["jet_lost", "war/plane-falls"],
      ["bomber_lost", "war/bomber-falls"],
      ["transport_lost", "war/plane-falls"],
    ],
  },
  {
    key: "country",
    shows: [
      ["building_done", "build/done"],
      ["building_better", "build/upgrade"],
      ["building_falls", "build/destroyed"],
      ["power_back", "build/on"],
      ["coins", "state/gold"],
      ["country_falls", "state/nation-falls"],
      ["firework", "world/fireworks"],
    ],
  },
  {
    key: "influence",
    shows: [
      ["grid_falls", null],
      ["transformer_blows", null],
      ["town_relights", null],
      ["purse_opens", null],
      ["land_pays", null],
    ],
  },
  {
    key: "sky",
    shows: [
      ["sky_rain", null],
      ["sky_storm", null],
      ["sky_snow", null],
      ["sky_aurora", null],
    ],
  },
];

export const ALERTS: readonly DangerKind[] = [
  "attack",
  "landing",
  "strike",
  "airborne",
  "nuke",
  "mirv",
  "fleet",
  "betrayal",
];

/** What is heard of a place, over and over while the camera is there. */
export const AMBIENCES: readonly Place[] = [
  "amb/space",
  "amb/sky",
  "amb/sea",
  "amb/land",
  "amb/south",
  "amb/savanna",
  "amb/jungle",
  "amb/desert",
  "amb/cold",
  "amb/rain",
  "amb/storm",
  "amb/night",
  "amb/city",
  "amb/farm",
  "amb/forest",
  "amb/factory",
  "amb/port",
  "amb/airport",
  "amb/mine",
  "amb/pump",
  "amb/silo",
  "amb/radar",
];

/** The key of its name among the texts of the gallery. */
export function ambienceKey(place: Place): string {
  return place.replace("/", "_");
}

const SOUND_OF: ReadonlyMap<Show, SoundEffect | null> = new Map(
  GALLERY.flatMap((g) => g.shows),
);

/** Heard at least this much where the player has just clicked. */
const LEAST = 0.6;

/**
 * What is played over and over for a while, since one of it is next to
 * nothing: a front shows a little of itself at each tick of the game.
 */
const REPEATS: Partial<Record<Show, { every: number; times: number }>> = {
  ...Object.fromEntries(
    GALLERY.find((g) => g.key === "front")!.shows.map(([show]) => [
      show,
      { every: 100, times: 70 },
    ]),
  ),
  firework: { every: 380, times: 7 },
  dogfight: { every: 450, times: 5 },
  transformer_blows: { every: 160, times: 12 },
  land_pays: { every: 220, times: 14 },
};

/** The sound of a front, which lasts as long as it does. */
const BED_OF: Partial<Record<Show, BedName>> = {
  front_advance: "war/front-advance",
  front_skirmish: "war/front-skirmish",
  front_battle: "war/front-battle",
  front_breakthrough: "war/front-breakthrough",
  front_furnace: "war/front-furnace",
  front_siege: "war/front-siege",
};

/** Ends the one that is still being repeated. */
let hush: (() => void) | null = null;

/** Plays `show` at that point of the screen. Nothing of the game changes. */
export function playShow(
  show: Show,
  desk: CheatDesk,
  x: number,
  y: number,
): void {
  if (show.startsWith("alert_")) return;
  const { camera, view, eventBus } = desk.place;
  const at = camera.screenToWorldCoordinatesFloat(x, y);
  if (isSky(show)) {
    view.callSky(show.slice(4) as CalledSky, at.x, at.y);
    return;
  }
  const owner = desk.me()?.smallID() ?? 0;
  const cue = SOUND_OF.get(show) ?? null;
  const ear = new Ear(camera, desk.game);
  const once = () => {
    view.playScene(show as SceneName, at.x, at.y, owner);
    if (cue === null) return;
    const heard = ear.atPoint(at.x, at.y, {
      size: SIZE[cue],
      carries: CARRIES[cue],
      least: LEAST,
    });
    if (heard !== null) eventBus.emit(new PlaySoundEffectEvent(cue, heard));
  };
  hush?.();
  once();
  const again = REPEATS[show];
  if (again === undefined) return;
  const bed = BED_OF[show];
  if (bed !== undefined) setBed(bed, LEAST);
  let left = again.times - 1;
  const beat = setInterval(() => {
    once();
    if (--left <= 0) hush?.();
  }, again.every);
  hush = () => {
    clearInterval(beat);
    if (bed !== undefined) setBed(bed, 0);
    hush = null;
  };
}

/** The danger signal around the screen, as if the biggest rival were behind
 *  it, with the sound that goes with it. */
export function playAlert(kind: DangerKind, desk: CheatDesk): void {
  const me = desk.me();
  const by = desk.countries().find((p) => p !== me) ?? null;
  const from = by === null ? null : (by.nameLocation() ?? null);
  const { game } = desk;
  document.querySelector<AlertFrame>("alert-frame")?.raise({
    kind,
    by,
    place: null,
    from:
      from !== null && game.isValidCoord(Math.round(from.x), Math.round(from.y))
        ? game.ref(Math.round(from.x), Math.round(from.y))
        : null,
  });
}

/** The two ways a game ends. */
export const ENDINGS = ["victory", "defeat"] as const;
export type Ending = (typeof ENDINGS)[number];

let ending = false;

/** The last scene of a game, with its music: the game goes on behind it. */
export async function playEnding(kind: Ending, desk: CheatDesk): Promise<void> {
  const me = desk.me();
  if (me === null || ending) return;
  const { eventBus } = desk.place;
  eventBus.emit(new PlaySoundEffectEvent(`state/${kind}`));
  if (!finalePlays()) return;
  hush?.();
  ending = true;
  const game = desk.game;
  const land = game.numLandTiles() - game.numTilesWithFallout();
  eventBus.emit(new FrameCountryEvent(me, 2400));
  try {
    await playFinale({
      kind,
      title: translateText(
        `win_modal.${kind === "victory" ? "you_won" : "died"}`,
      ),
      line: translateText("win_modal.finale_won", {
        pct: formatPercentage(me.numTilesOwned() / Math.max(1, land)),
        time: renderDuration(game.elapsedGameSeconds()),
      }),
      ...onStage(me),
    });
  } finally {
    ending = false;
  }
}
