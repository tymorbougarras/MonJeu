/**
 * The test panel's one-click settings: "test the navy", "test the bombs",
 * "test peace", and those the player keeps under a name of their own.
 */

import type { CheatRules } from "@sovnation/engine-api/Cheats";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import { PlayerType, UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { OfIconName } from "../components/OfIcon";
import { GoToPlayerEvent, GoToPositionEvent } from "../TransformHandler";
import { translateText } from "../Utils";
import type { PlayerView } from "../view";
import type { CheatDesk } from "./CheatDesk";
import { EYES, type Eye } from "./CheatEyes";

export const PRESETS = ["navy", "bombs", "peace"] as const;
export type PresetName = (typeof PRESETS)[number];

export const PRESET_ICONS: Record<PresetName, OfIconName> = {
  navy: "warship",
  bombs: "atom-bomb",
  peace: "peace",
};

/** Everything free, quick and open, for the player alone. */
const FREE_HANDS: CheatRules = {
  gold: "me",
  unlock: "me",
  instant: "me",
  ready: "me",
};

/** Tiles between the player's fleet and the one that faces it. */
const FACE_TO_FACE = 70;
/** How far from the country open sea is looked for. */
const SEA_REACH = 600;
/** Open sea: water this far on each side. */
const OPEN = 18;

export async function runPreset(
  name: PresetName,
  desk: CheatDesk,
): Promise<void> {
  const me = desk.me();
  if (me === null || !me.isAlive()) return;
  const home = placeOf(me, desk);
  const rival = nearestNation(me, desk);
  switch (name) {
    case "navy": {
      desk.setRules({ ...FREE_HANDS, lawless: true, ...staying(desk) });
      const sea = home === null ? null : openSea(home, desk);
      if (sea === null) break;
      await launch(desk, me, sea);
      const there = rival === null ? null : openSea(sea, desk, FACE_TO_FACE);
      if (rival !== null && there !== null) {
        await desk.order(
          { do: "pact", a: me.id(), b: rival.id(), pact: "war" },
          null,
        );
        await launch(desk, rival, there);
      }
      goTo(sea, desk);
      break;
    }
    case "bombs":
      desk.setRules({ ...FREE_HANDS, ...staying(desk) });
      desk.endTruce();
      if (home === null) break;
      await desk.order(
        {
          do: "place",
          player: me.id(),
          unit: UnitType.MissileSilo,
          tile: home,
          level: 5,
          count: 1,
        },
        null,
      );
      desk.place.eventBus.emit(new GoToPlayerEvent(me));
      break;
    case "peace":
      desk.setRules({ ready: "me", ...staying(desk) });
      if (rival === null) break;
      await desk.order(
        { do: "pact", a: rival.id(), b: me.id(), pact: "war" },
        null,
      );
      await desk.order(
        { do: "pact", a: rival.id(), b: me.id(), pact: "offer" },
        null,
      );
      break;
  }
  desk.say(
    translateText(`cheat_panel.preset.${name}.done`, {
      name: rival?.displayName() ?? translateText("cheat_panel.nobody"),
    }),
    "good",
  );
}

async function launch(
  desk: CheatDesk,
  p: PlayerView,
  tile: TileRef,
): Promise<void> {
  const fleet: readonly [UnitType, number][] = [
    [UnitType.Warship, 4],
    [UnitType.Submarine, 2],
    [UnitType.AircraftCarrier, 1],
  ];
  await Promise.all(
    fleet.map(([unit, count]) =>
      desk.order(
        { do: "place", player: p.id(), unit, tile, level: 1, count },
        null,
      ),
    ),
  );
}

/** What a preset leaves as it is: troops given above what a country may hold
 *  stay given, and the season stays the one it is. */
function staying(desk: CheatDesk): CheatRules {
  const { caps, seasonShift } = desk.cheats;
  return { caps, seasonShift };
}

function goTo(tile: TileRef, desk: CheatDesk): void {
  const { game } = desk;
  desk.place.eventBus.emit(new GoToPositionEvent(game.x(tile), game.y(tile)));
}

/** Where the country's name stands: well inside its land. */
export function placeOf(p: PlayerView, desk: CheatDesk): TileRef | null {
  const at = p.nameLocation();
  if (at === undefined) return null;
  const [x, y] = [Math.round(at.x), Math.round(at.y)];
  return desk.game.isValidCoord(x, y) ? desk.game.ref(x, y) : null;
}

/** The nation whose land is closest, tribes left out. */
export function nearestNation(
  p: PlayerView,
  desk: CheatDesk,
): PlayerView | null {
  const from = placeOf(p, desk);
  if (from === null) return null;
  let best: PlayerView | null = null;
  let bestAt = Infinity;
  for (const other of desk.countries()) {
    if (other === p || other.type() === PlayerType.Bot) continue;
    const at = placeOf(other, desk);
    if (at === null) continue;
    const d = desk.game.euclideanDistSquared(from, at);
    if (d < bestAt) [best, bestAt] = [other, d];
  }
  return best;
}

/** The nearest open sea at least `least` tiles from there. */
function openSea(from: TileRef, desk: CheatDesk, least = 0): TileRef | null {
  const { game } = desk;
  const [x0, y0] = [game.x(from), game.y(from)];
  const wet = (x: number, y: number) =>
    game.isValidCoord(x, y) && game.isOcean(game.ref(x, y));
  const open = (x: number, y: number) =>
    wet(x, y) &&
    wet(x - OPEN, y) &&
    wet(x + OPEN, y) &&
    wet(x, y - OPEN) &&
    wet(x, y + OPEN);
  for (let r = Math.max(4, least); r <= SEA_REACH; r += 6) {
    for (let i = -r; i <= r; i += 6) {
      for (const [x, y] of [
        [x0 + i, y0 - r],
        [x0 + i, y0 + r],
        [x0 - r, y0 + i],
        [x0 + r, y0 + i],
      ]) {
        if (open(x, y)) return game.ref(x, y);
      }
    }
  }
  return null;
}

// ------------------------------------------------------------ the player's

export interface OwnPreset {
  id: string;
  name: string;
  rules: CheatRules;
  eyes: Eye[];
}

const KEY = "sov-cheat-presets";
export const MAX_OWN_PRESETS = 12;

export function ownPresets(): OwnPreset[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? (kept as OwnPreset[]) : [];
  } catch {
    return [];
  }
}

function keep(presets: readonly OwnPreset[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(presets));
  } catch (err) {
    console.warn("The test panel's settings could not be kept", err);
  }
}

/** Keeps the switches as they stand, under that name. */
export function keepPreset(name: string, desk: CheatDesk): void {
  // A country id means nothing in another game, nor does a given army or date.
  const { frozen } = desk.cheats;
  const rules: CheatRules = {
    ...desk.cheats,
    caps: undefined,
    finaleMinute: undefined,
    seasonShift: undefined,
    frozen: frozen === "all" ? frozen : undefined,
  };
  keep(
    [
      ...ownPresets(),
      {
        id: crypto.randomUUID(),
        name: name.trim().slice(0, 40),
        rules,
        eyes: desk.eyes.list(),
      },
    ].slice(-MAX_OWN_PRESETS),
  );
}

export function forgetPreset(id: string): void {
  keep(ownPresets().filter((p) => p.id !== id));
}

export function runOwnPreset(preset: OwnPreset, desk: CheatDesk): void {
  desk.eyes.set(EYES.filter((e) => preset.eyes.includes(e)));
  desk.setRules(
    { ...preset.rules, ...staying(desk) },
    translateText("cheat_panel.preset.own_done", { name: preset.name }),
  );
}
