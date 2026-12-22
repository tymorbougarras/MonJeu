/**
 * What is chosen in the test panel's tabs: the country at hand, the unit to
 * set down, the size of the brush. Kept for this browser tab, so that a
 * return point or a jump ahead brings the panel back as it was.
 */

import type { CheatAttack, CheatEdit } from "@sovnation/engine-api/Cheats";
import { type PlayerID, UnitType } from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import type { JumpPilot } from "../TimeJump";

export const TABS = ["me", "map", "nations", "time", "show", "tools"] as const;
export type Tab = (typeof TABS)[number];

export const MAP_WAYS = ["place", "paint", "edit", "fill"] as const;
export type MapWay = (typeof MAP_WAYS)[number];

export interface Picks {
  tab: Tab;
  /** The "Map" tab: what a click does, and for whom. Null: the player. */
  way: MapWay;
  placeFor: PlayerID | null;
  unit: UnitType;
  level: number;
  count: number;
  paintFor: PlayerID | null;
  /** The brush clears the land instead. */
  erase: boolean;
  radius: number;
  whole: boolean;
  edit: CheatEdit | "inspect";
  giveTo: PlayerID | null;
  crowd: number;
  /** The "Nations" tab. */
  country: PlayerID | null;
  /** Whom its pacts and wars are with. Null: the player. */
  other: PlayerID | null;
  attack: CheatAttack;
  share: number;
  salvo: number;
  influence: InfluenceKind;
  /** The sum put on a head. */
  bounty: number;
  /** The "Time" tab. */
  minute: number;
  pilot: JumpPilot;
  /** The gallery's shelf. */
  shelf: string;
}

const FIRST: Picks = {
  tab: "me",
  way: "place",
  placeFor: null,
  unit: UnitType.City,
  level: 1,
  count: 1,
  paintFor: null,
  erase: false,
  radius: 12,
  whole: false,
  edit: "inspect",
  giveTo: null,
  crowd: 5,
  country: null,
  other: null,
  attack: "attack",
  share: 0.5,
  salvo: 3,
  influence: "embargo",
  bounty: 1_000_000,
  minute: 20,
  pilot: "nation",
  shelf: "bombs",
};

const KEY = "sov-cheat-picks";

/** This tab's own, else as a first time. */
export function loadPicks(): Picks {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as object;
    return { ...FIRST, ...kept };
  } catch {
    return { ...FIRST };
  }
}

export function savePicks(picks: Picks): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(picks));
  } catch {
    // Not kept: the panel opens on its first choices.
  }
}
