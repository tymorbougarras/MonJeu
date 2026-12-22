/**
 * The effects of the game, one by one and on demand: what the solo test
 * panel's gallery plays where the player clicks. Nothing is redrawn here:
 * each scene calls the recipe the game itself calls for that moment.
 */

import {
  UT_AIRCRAFT_CARRIER,
  UT_ATOM_BOMB,
  UT_BOMBER,
  UT_CARGO_PLANE,
  UT_CITY,
  UT_CRUISE_MISSILE,
  UT_FIGHTER_JET,
  UT_HYDROGEN_BOMB,
  UT_MIRV,
  UT_SAM_MISSILE,
  UT_SHELL,
  UT_SUBMARINE,
  UT_TRADE_SHIP,
  UT_TRANSPORT,
  UT_TRANSPORT_PLANE,
  UT_WARSHIP,
} from "../../types";
import { drawnSize } from "../units/UnitLooks";
import { Ending, type Wreck } from "../units/Wrecks";
import {
  advance,
  battle,
  breakthrough,
  type Clash,
  furnace,
  heart,
  siege,
  skirmish,
} from "./battle";
import { backSnaps, middleSinks } from "./bridge";
import { EMP_REACH, empImpact, empLaunch, empOver, empShotDown } from "./emp";
import { iceShatters } from "./iceBreaks";
import {
  gridFalls,
  landPays,
  purseOpens,
  townRelights,
  transformerBlows,
} from "./influence";
import {
  captured,
  catapult,
  dives,
  gunBurst,
  muzzle,
  samLaunch,
  seaLaunch,
  shipLaunched,
  siloLaunch,
  surfaces,
  takeOff,
} from "./movements";
import {
  bombStick,
  coins,
  countryFalls,
  firestorm,
  firework,
  type Kitchen,
  omen,
  type Rgb,
  shine,
  TAU,
  warhead,
} from "./recipes";

export const SCENES = [
  // Bombs.
  "omen_atom",
  "omen_hydrogen",
  "omen_mirv",
  "omen_strike",
  "omen_emp",
  "atom",
  "hydrogen",
  "mirv_opens",
  "mirv_lance",
  "mirv_end",
  "strike",
  "bomb_stick",
  "emp_launch",
  "emp_hit",
  "emp_stopped",
  "power_back",
  "silo_launch",
  "silo_launch_big",
  "sam_launch",
  "shot_down",
  // The front.
  "front_advance",
  "front_skirmish",
  "front_battle",
  "front_breakthrough",
  "front_furnace",
  "front_siege",
  // The sea.
  "ship_launched",
  "cannon",
  "shell_hit",
  "sea_launch",
  "surfaces",
  "dives",
  "boarded",
  "beach",
  "warship_lost",
  "submarine_lost",
  "carrier_lost",
  "trade_lost",
  "ice_shatters",
  "bridge_snaps",
  // The air.
  "take_off",
  "catapult",
  "dogfight",
  "paradrop",
  "jet_lost",
  "bomber_lost",
  "transport_lost",
  // The country.
  "building_done",
  "building_better",
  "building_falls",
  "coins",
  "country_falls",
  "firework",
  // Influence.
  "grid_falls",
  "transformer_blows",
  "town_relights",
  "purse_opens",
  "land_pays",
] as const;
export type SceneName = (typeof SCENES)[number];

/** Radii of what is announced and falls (StrikeRules, MIRV_REACH). */
const ATOM = 30;
const HYDROGEN = 100;
const WARHEAD = 18;
const MIRV = 95;
const STRIKE = 7;
/** A hole in the ice, about an atom bomb's. */
const ICE_HOLE = 18;
/** Out of the way of the units' own ids: no omen of theirs is called off. */
const OMEN_TAG = -1;

/** An EMP missile is announced in blue. */
const EMP_COLOR: Rgb = [0.45, 0.8, 1];
const FOE: Rgb = [0.78, 0.2, 0.2];

export interface Stage {
  k: Kitchen;
  zoom: number;
  owner: number;
  color: Rgb;
  /** Ticks since the game started, for what beats with them. */
  ticks: number;
  wreck(w: Wreck): void;
  /** A unit that ends: brought down (`fell`), or where it was going. */
  ends(type: string, fell: boolean, heading: number): void;
}

/** Plays `name` at (x, y), in tiles. */
export function playScene(
  name: SceneName,
  s: Stage,
  x: number,
  y: number,
): void {
  const { k, color, zoom } = s;
  const heading = -0.5;
  const drawn = (type: string) => drawnSize(type, zoom);
  switch (name) {
    case "omen_atom":
      return omen(k, x, y, ATOM, 2.6, OMEN_TAG);
    case "omen_hydrogen":
      return omen(k, x, y, HYDROGEN, 4.2, OMEN_TAG);
    case "omen_mirv":
      return omen(k, x, y, MIRV, 8, OMEN_TAG);
    case "omen_strike":
      return omen(k, x, y, STRIKE, 1.2, OMEN_TAG);
    case "omen_emp":
      return omen(k, x, y, EMP_REACH, 1.6, OMEN_TAG, EMP_COLOR);
    case "atom":
      return s.ends(UT_ATOM_BOMB, false, heading);
    case "hydrogen":
      return s.ends(UT_HYDROGEN_BOMB, false, heading);
    case "mirv_opens":
      return s.ends(UT_MIRV, false, heading);
    // Not through ends(): the game counts its warheads, and would add the
    // end of the raid by itself.
    case "mirv_lance":
      return warhead(k, x, y, WARHEAD, true);
    case "mirv_end":
      return firestorm(k, x, y, MIRV * 0.7);
    case "strike":
      return s.ends(UT_CRUISE_MISSILE, false, heading);
    case "bomb_stick":
      return bombStick(k, x, y, heading);
    case "emp_launch":
      return empLaunch(k, x, y, heading);
    case "emp_hit":
      return empImpact(k, x, y, heading, true);
    case "emp_stopped":
      return empShotDown(k, x, y);
    case "power_back":
      return empOver(k, x, y);
    case "silo_launch":
      return siloLaunch(k, x, y, 1);
    case "silo_launch_big":
      return siloLaunch(k, x, y, 1.6);
    case "sam_launch":
      return samLaunch(k, x, y);
    case "shot_down":
      return s.ends(UT_SAM_MISSILE, true, heading);
    case "front_advance":
      return front(s, x, y, 0.3, advance);
    case "front_skirmish":
      return front(s, x, y, 0.35, skirmish);
    case "front_battle":
      return front(s, x, y, 0.65, battle);
    case "front_breakthrough":
      return front(s, x, y, 0.8, breakthrough);
    case "front_furnace":
      return front(s, x, y, 1, furnace);
    case "front_siege":
      return front(s, x, y, 0.8, (kitchen, c) =>
        siege(kitchen, c, x + 9, y + 4),
      );
    case "ship_launched":
      return shipLaunched(k, x, y, drawn(UT_WARSHIP), color);
    case "cannon":
      return muzzle(k, x, y, { heading, size: 1.5 });
    case "shell_hit":
      return s.ends(UT_SHELL, false, heading);
    case "sea_launch":
      return seaLaunch(k, x, y);
    case "surfaces":
      return surfaces(k, x, y, heading, drawn(UT_SUBMARINE));
    case "dives": {
      const seconds = 1.8;
      s.wreck({
        type: UT_SUBMARINE,
        owner: s.owner,
        ...{ x, y, heading, seconds },
        ending: Ending.Dives,
      });
      return dives(k, x, y, heading, drawn(UT_SUBMARINE), seconds);
    }
    case "boarded":
      return captured(k, x, y, drawn(UT_TRADE_SHIP), color);
    case "beach":
      return s.ends(UT_TRANSPORT, false, heading);
    case "warship_lost":
      return s.ends(UT_WARSHIP, true, heading);
    case "submarine_lost":
      return s.ends(UT_SUBMARINE, true, heading);
    case "carrier_lost":
      return s.ends(UT_AIRCRAFT_CARRIER, true, heading);
    case "trade_lost":
      return s.ends(UT_TRADE_SHIP, true, heading);
    case "ice_shatters":
      return iceShatters(k, x, y, ICE_HOLE, 0, 0.5);
    case "bridge_snaps":
      backSnaps(k, x, y);
      return middleSinks(k, x - 5, y, x + 5, y);
    case "take_off":
      return takeOff(k, x, y, heading, drawn(UT_CARGO_PLANE));
    case "catapult":
      return catapult(k, x, y, heading, drawn(UT_AIRCRAFT_CARRIER).length);
    case "dogfight":
      return gunBurst(k, x, y, x + 12, y - 5);
    case "paradrop":
      return s.ends(UT_TRANSPORT_PLANE, false, heading);
    case "jet_lost":
      return s.ends(UT_FIGHTER_JET, true, heading);
    case "bomber_lost":
      return s.ends(UT_BOMBER, true, heading);
    case "transport_lost":
      return s.ends(UT_TRANSPORT_PLANE, true, heading);
    case "building_done":
      return shine(k, x, y, 7, color, 16);
    case "building_better":
      return shine(k, x, y, 5.5, [1, 0.86, 0.5], 12);
    case "building_falls":
      return s.ends(UT_CITY, true, heading);
    case "coins":
      return coins(k, x, y, 250_000);
    case "country_falls":
      return countryFalls(k, x, y, 34, color);
    case "firework":
      return firework(
        k,
        x + (k.random() - 0.5) * 46,
        y + (k.random() - 0.5) * 26,
        6 + k.random() * 3,
        color,
      );
    case "grid_falls":
      return gridFalls(k, x, y);
    case "transformer_blows":
      return transformerBlows(k, ...near(k, x, y, 14), 0);
    case "town_relights":
      return townRelights(k, x, y, 0);
    case "purse_opens":
      return purseOpens(k, x, y);
    case "land_pays":
      return landPays(k, ...near(k, x, y, 9));
  }
}

/** Somewhere around (x, y): for what the game does in many places at once. */
function near(k: Kitchen, x: number, y: number, r: number): [number, number] {
  return [x + (k.random() - 0.5) * 2 * r, y + (k.random() - 0.5) * 1.2 * r];
}

/** A tick of a front that runs along a line, a few squares wide. */
function front(
  s: Stage,
  x: number,
  y: number,
  heat: number,
  fight: (k: Kitchen, c: Clash) => void,
): void {
  const way = -0.35;
  const at = (i: number): Clash => ({
    // Across the way it moves.
    x: x - Math.sin(way) * i * 8,
    y: y + Math.cos(way) * i * 8,
    way,
    heat,
    balance: 0.55 + 0.2 * Math.sin((s.ticks / 40) * TAU),
    room: 3,
    taker: s.color,
    loser: FOE,
  });
  for (let i = -2; i <= 2; i++) fight(s.k, at(i));
  if (heat >= 0.6) heart(s.k, at(0), s.ticks, 1);
}
