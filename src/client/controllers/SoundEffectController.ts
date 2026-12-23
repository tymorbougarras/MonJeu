import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  AllPlayers,
  type GameUpdates,
  MessageType,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  type DisplayMessageUpdate,
  GameUpdateType,
  type UnitUpdate,
} from "@sovnation/engine-api/game/GameUpdates";
import { ATOM_BLAST, HYDROGEN_BLAST } from "@sovnation/engine-lib/game/Balance";
import {
  WORLD_EVENTS,
  WorldEventKind,
  WorldEventPhase,
} from "@sovnation/engine-lib/game/WorldEvents";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../Controller";
import type { DangerKind } from "../hud/danger/DangerArt";
import { DangerEvent } from "../hud/danger/DangerWatch";
import { coinsDue } from "../sound/Coins";
import { preloadCue } from "../sound/CuePlayer";
import type { Ear, Source } from "../sound/Ear";
import { cueWeight, PlaySoundEffectEvent, SoundEffect } from "../sound/Sounds";
import { VICTORY } from "../sovnation/FinaleTimes";
import { myShipNear, touchesMe, worldEventTouchesMe } from "../TouchesMe";
import { SendDeleteUnitIntentEvent } from "../Transport";
import { GameView, PlayerView, UnitView } from "../view";

/** What is heard when I build one: each place and each unit has its own. */
export const BUILT: Partial<Record<UnitType, SoundEffect>> = {
  [UnitType.City]: "build/city",
  [UnitType.Farm]: "build/farm",
  [UnitType.Port]: "build/port",
  [UnitType.Factory]: "build/factory",
  [UnitType.Airport]: "build/airport",
  [UnitType.DefensePost]: "build/post",
  [UnitType.SAMLauncher]: "build/sam",
  [UnitType.MissileSilo]: "build/silo",
  [UnitType.CoastalBattery]: "build/battery",
  [UnitType.OilWell]: "build/oil",
  [UnitType.GasField]: "build/gas",
  [UnitType.GoldMine]: "build/gold",
  [UnitType.GrainFields]: "build/grain",
  [UnitType.UraniumMine]: "build/uranium",
  [UnitType.Plantation]: "build/plantation",
  [UnitType.Fishery]: "build/fishery",
  [UnitType.RareEarthMine]: "build/rare-earth",
  [UnitType.LumberCamp]: "build/lumber",
  [UnitType.MilitaryBridge]: "bridge/laid",
  [UnitType.Warship]: "build/warship",
  [UnitType.AircraftCarrier]: "build/carrier",
  [UnitType.Submarine]: "build/submarine",
  [UnitType.Bomber]: "build/bomber",
  [UnitType.TransportShip]: "order/boat",
  [UnitType.TransportPlane]: "order/plane",
};

function isRetreating(unit: UnitView): boolean {
  return (
    unit.type() === UnitType.Warship &&
    unit.warshipState().state === "retreating"
  );
}

/** How each ship ends. */
export const LOST: Partial<Record<UnitType, SoundEffect>> = {
  [UnitType.Warship]: "war/warship-lost",
  [UnitType.Submarine]: "war/sub-lost",
  [UnitType.AircraftCarrier]: "war/carrier-lost",
};

const SHIPS: ReadonlySet<UnitType> = new Set([
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
]);

const PLACES: ReadonlySet<UnitType> = new Set(
  (Object.keys(BUILT) as UnitType[]).filter(
    (t) =>
      !SHIPS.has(t) &&
      t !== UnitType.Bomber &&
      t !== UnitType.TransportShip &&
      t !== UnitType.TransportPlane,
  ),
);

/** Goods on their way: nine updates out of ten late in a game, and nothing to
 *  hear in any of them. */
const TRAFFIC: ReadonlySet<UnitType> = new Set([
  UnitType.Train,
  UnitType.TradeShip,
  UnitType.CargoPlane,
]);

/**
 * How much of the map each thing covers, in tiles, as it is drawn: what is
 * too small to be made out isn't heard, and a great blast still is when only
 * its rim shows (sound/Ear.ts). A building or a ship is about USUAL_SIZE.
 */
export const SIZE: Partial<Record<SoundEffect, number>> = {
  "war/shell": 3,
  "war/shell-hit": 3,
  "war/battery-shell": 4,
  "war/gun-burst": 3,
  "war/ship-hit": 4,
  "war/sam-launch": 4,
  "war/jet-off": 4,
  "war/catapult": 4,
  "war/plane-falls": 5,
  "war/intercept": 10,
  "war/strike-hit": 12,
  "war/emp-launch": 4,
  "war/emp-hit": 8,
  "war/emp-stopped": 10,
  "war/omen-emp": 8,
  "war/omen-strike": 12,
  "war/bomb-stick": 14,
  "war/ship-sinks": 8,
  "war/sub-lost": 14,
  "war/warship-lost": 18,
  "war/carrier-lost": 34,
  "war/landing": 14,
  "war/paradrop": 14,
  "war/airdrop": 46,
  "war/atom-launch": 10,
  "war/hydrogen-launch": 14,
  "war/mirv-launch": 20,
  "war/atom-hit": 34,
  "war/omen-atom": 34,
  "war/hydrogen-hit": 90,
  "war/omen-hydrogen": 90,
  "war/mirv-opens": 90,
  "war/omen-mirv": 90,
  "war/mirv-lance": 16,
  "war/mirv-end": 120,
  "bridge/open": 14,
  "bridge/shut": 12,
  "bridge/reopen": 12,
  "bridge/broken": 14,
  "bridge/struck": 14,
  "bridge/pulled": 14,
};

/**
 * What shakes the world is heard past the edge of the screen, lower and more
 * muffled with the distance, up to this many tiles of World 4000 (some 10 km
 * each), when it touches me. Everything else is only heard where it is seen.
 */
export const CARRIES: Partial<Record<SoundEffect, number>> = {
  "war/atom-hit": 450,
  "war/hydrogen-hit": 900,
  "war/mirv-opens": 1_100,
  "war/mirv-end": 1_400,
  "war/carrier-lost": 280,
  "world/volcano": 900,
  "world/earthquake": 700,
  "world/tsunami": 700,
};
/** Any other event of the world that isn't of the season: those come every
 *  minute somewhere, and are heard where they are seen. */
const WORLD_CARRIES = 450;

/**
 * A bomb: its launch, its omen and how long that lasts, its blow.
 *
 * The omens last as long as the shadows the effects draw on the target
 * (ANNOUNCED in render/gl/effects/EffectsDirector.ts), and the blows follow
 * their scenes to the tenth of a second (cues_war.py). So do the losses at
 * sea and in the air, the landings and the drops.
 */
interface Bomb {
  launch: SoundEffect;
  /** What tightens the air over its target, and for how long. */
  omen?: { cue: SoundEffect; seconds: number };
  hit: SoundEffect;
  /** Starts with a silence, and brings down all that falls with it. */
  razes?: boolean;
}

export const BOMBS: Partial<Record<UnitType, Bomb>> = {
  [UnitType.AtomBomb]: {
    launch: "war/atom-launch",
    omen: { cue: "war/omen-atom", seconds: 2.6 },
    hit: "war/atom-hit",
    razes: true,
  },
  [UnitType.HydrogenBomb]: {
    launch: "war/hydrogen-launch",
    omen: { cue: "war/omen-hydrogen", seconds: 4.2 },
    hit: "war/hydrogen-hit",
    razes: true,
  },
  [UnitType.MIRV]: {
    launch: "war/mirv-launch",
    omen: { cue: "war/omen-mirv", seconds: 5 },
    hit: "war/mirv-opens",
  },
  [UnitType.CruiseMissile]: {
    launch: "war/sea-launch",
    omen: { cue: "war/omen-strike", seconds: 1.2 },
    hit: "war/strike-hit",
  },
  [UnitType.EmpMissile]: {
    launch: "war/emp-launch",
    omen: { cue: "war/omen-emp", seconds: 1.6 },
    hit: "war/emp-hit",
  },
};

/** Tiles round where each falls that it hurts (Balance.ts). */
const REACHES: Partial<Record<UnitType, number>> = {
  [UnitType.AtomBomb]: ATOM_BLAST.outer,
  [UnitType.HydrogenBomb]: HYDROGEN_BLAST.outer,
  [UnitType.MIRV]: 20,
  [UnitType.MIRVWarhead]: 18,
  [UnitType.CruiseMissile]: 8,
  [UnitType.EmpMissile]: 6,
};

/**
 * A nuclear weapon that falls between others: neither its launch nor its omen,
 * one dull blow from far away, much lower than the smallest thing done to me
 * (their files are 10 to 15 dB louder than a gun's). One stands for all those
 * of the same minute.
 */
const RUMBLES = {
  "war/atom-hit": 0.14,
  "war/hydrogen-hit": 0.1,
  "war/mirv-end": 0.1,
} as const satisfies Partial<Record<SoundEffect, number>>;
/** How muffled it is, and the level under which it isn't worth it. */
const RUMBLE_FAR = 0.85;
const RUMBLE_LEAST = 0.25;
const NUCLEAR: Partial<Record<UnitType, keyof typeof RUMBLES | null>> = {
  [UnitType.AtomBomb]: "war/atom-hit",
  [UnitType.HydrogenBomb]: "war/hydrogen-hit",
  // It only opens: its raid says the rest.
  [UnitType.MIRV]: null,
};
/** What is left of any other great moment (a carrier) between others. */
const GREAT_OTHERS = 0.5;

/** A shot or a ship this near one of mine, in tiles, is my business. */
const AT_MY_SIDE = 20;
/** And a shell that falls this near it. */
const CLOSE_CALL = 6;

const TICKS_A_SECOND = 10;

/** A building or a ship is new for this long. */
const NEW_TICKS = 25;

/** The raid is over after this many ticks without a warhead; fewer warheads
 *  than this was no raid. The effects end it by the same rule. */
const RAID_OVER_TICKS = 6;
const RAID_LEAST = 5;

/** What is left of an order's answer when it comes from out of view: the boat
 *  that leaves another coast, the silo that opens at home. */
const ANSWER = 0.45;

/** Its lance of light touches the ground this much earlier than in the file. */
const LANCE_FROM = 0.09;

/** Planes that drop their men this close to each other, in ticks and tiles,
 *  are one drop (they share their ripples, effects/airborne.ts): one whole sky
 *  of canopies is heard, the others only open theirs. */
const DROP_TICKS = 50;
const DROP_WIDE = 46;

/** A fighter fires at what it hunts from this near, one tick in four, as the
 *  effects draw it. */
const DOGFIGHT = 16;
const BURST_EVERY = 4;

/** Ticks before the same thing is worth hearing again. */
const EVERY = {
  warhead: 2,
  ruin: 6,
  rubble: 45,
  hands: 8,
  upgrade: 3,
  done: 4,
  shellHit: 3,
  burst: 5,
  station: 10,
  hull: 50,
  salvo: 3,
  power: 3,
  bridge: 6,
  thunder: 15,
  rumble: 600,
  embargo: 900,
  prize: 8,
  repair: 20,
} as const;

/** Ticks after a great bomb before a bridge it breaks goes in the water: its
 *  timbers would be lost in the blast. */
const SINKS_AFTER = 9;

/** Within this many tiles of where it was going, it had arrived. */
const ARRIVED = 4;

/** From these levels on a building is another one: a large town, then a
 *  metropolis. It is rebuilt behind its scaffolding. */
const STAGES = [
  { from: 6, cue: "build/stage-3" },
  { from: 3, cue: "build/stage-2" },
] as const;

/** A shell leaving from this near a coastal battery is the battery's, a
 *  fighter from this near a carrier has left its deck. */
const MUZZLE = 3;

/**
 * What each danger sounds like, on the very frame its drawing lights up at
 * the edge of the screen (hud/danger/), from the same side and to the same
 * beat (cues_state.py).
 */
const ALARMS: Readonly<Record<DangerKind, SoundEffect>> = {
  attack: "alert/attacked",
  landing: "alert/landing",
  strike: "alert/air-raid",
  airborne: "alert/airborne",
  nuke: "alert/nuclear-atom",
  mirv: "alert/nuclear-mirv",
  fleet: "alert/blockade",
  betrayal: "state/betrayed",
};
/** Two dangers can share a drawing, never a sound. */
const FINER: Readonly<Record<string, SoundEffect | null>> = {
  salvo_incoming: "alert/salvo",
  hydrogen_bomb_inbound: "alert/nuclear-hydrogen",
  enemy_carrier_near: "alert/carrier-near",
  mercenaries_on_you: "alert/mercenaries",
  bridge_toward_you: "alert/bridge",
  // Heard with the other influences (InfluenceSoundController).
  guerrilla_on_you: null,
};
/** A danger on the edge of the screen isn't all in one ear. */
const ALARM_WIDEST = 0.6;

const key = (message: string) => message.replace("events_display.", "");

/** News of the engine that has a sound of its own, by its key. */
export const NEWS: Readonly<Record<string, SoundEffect>> = {
  bridgehead_lost: "alert/bad-news",
  carrier_out_of_service: "alert/bad-news",
  trade_ship_captured: "alert/bad-news",
  cargo_plane_captured: "alert/bad-news",
  landing_repelled: "alert/bad-news",
  landing_guns_lost: "alert/bad-news",
  salvo_sunk: "alert/bad-news",
  idle_prey: "alert/bad-news",
  feared_conqueror: "state/great-power",
  bridgehead_opened: "alert/notice",
  carrier_back_in_service: "alert/notice",
  blockade_holds: "alert/notice",
  holds_port: "alert/notice",
  holds_gun: "alert/notice",
  landing_guns_silenced: "alert/notice",
  alliance_renewed: "state/alliance-signed",
  carrier_driven_back: "alert/bad-news",
  warship_driven_back: "alert/bad-news",
  warship_kept_back: "alert/bad-news",
  warship_goes_to_mend: "alert/notice",
  warship_repairs_first: "alert/notice",
  submarine_heard: "alert/bad-news",
  passage_toll: "alert/bad-news",
  port_held: "alert/bad-news",
  gun_held: "alert/bad-news",
  fleet_war_over: "alert/notice",
  landing_guns_hold: "alert/bad-news",
  ships_icebound: "ice/caught",
  boat_sea_frozen: "ice/caught",
  boat_through_hurricane: "alert/bad-news",
  boat_through_storm: "alert/bad-news",
  boat_waits_hurricane: "alert/notice",
  boat_waits_storm: "alert/notice",
  ship_through_hurricane: "alert/bad-news",
  ship_through_storm: "alert/bad-news",
  ships_aside_hurricane: "alert/notice",
  ships_aside_storm: "alert/notice",
  ships_freed: "ice/freed",
  ice_front: "ice/joins",
  ice_front_ends: "ice/thaw",
  river_front: "alert/notice",
  river_front_ends: "alert/notice",
  boat_river_dry: "alert/bad-news",
  harvest: "world/harvest",
  buildings_flooded: "alert/bad-news",
  buildings_shaken: "alert/bad-news",
  fleet_without_port: "alert/bad-news",
  fleet_scuttled: "alert/bad-news",
  enemy_fleet_scuttled: "alert/notice",
  pocket_lost: "alert/bad-news",
  pocket_taken: "alert/notice",
  harvest_ruined_drought: "alert/bad-news",
  harvest_ruined_flood: "alert/bad-news",
  harvest_ruined_forest_fire: "alert/bad-news",
  harvest_ruined_locusts: "alert/bad-news",
  sites_stopped_drought: "alert/bad-news",
  sites_stopped_flood: "alert/bad-news",
  sites_stopped_forest_fire: "alert/bad-news",
  sites_stopped_locusts: "alert/bad-news",
  coup_lost: "alert/bad-news",
  monsoon: "world/monsoon",
  monsoon_ends: "world/monsoon-ends",
  monsoon_soon_asia: "alert/notice",
  monsoon_soon_amazon: "alert/notice",
  bounty_won: "influence/bounty-paid",
  bounty_unclaimed: "alert/notice",
  embargo_well_lost: "alert/bad-news",
  embargo_well_works: "alert/notice",
  guerrilla_lost: "alert/bad-news",
  guerrilla_chased: "alert/notice",
  mercenaries_beaten: "alert/notice",
  mercenaries_lost: "alert/bad-news",
  mercenaries_unpaid: "alert/bad-news",
  mercenaries_refunded: "alert/notice",
  mercenaries_never_came: "alert/notice",
  guerrilla_land_gone: "alert/notice",
  guerrilla_peace: "alert/notice",
  army_massing: "alert/notice",
  // How an attack of mine ended.
  attack_spent: "alert/notice",
  attack_stopped: "alert/notice",
  attack_front_gone: "alert/notice",
  attack_crushed: "alert/bad-news",
  attack_cut_off: "alert/bad-news",
  troops_trapped: "alert/bad-news",
  // What an order does next, when nothing else answers it.
  boat_troops_marching: "alert/notice",
  boat_target_friendly: "alert/notice",
  boat_target_peace: "alert/notice",
  boat_target_protected: "alert/notice",
  // The report, once the smoke has cleared.
  bomb_report: "alert/notice",
  salvo_report: "alert/notice",
  bomb_suffered: "alert/bad-news",
  salvo_suffered: "alert/bad-news",
  peace_nukes_cancelled: "alert/notice",
  alliance_nukes_destroyed_incoming: "alert/notice",
  alliance_nukes_destroyed_outgoing: "alert/bad-news",
  wants_to_renew_alliance: "state/alliance-asked",
  // Troops that turn back without having been told to.
  boat_land_allied: "alert/notice",
  boat_land_peace: "alert/notice",
  boat_land_taken: "alert/bad-news",
  boat_carrier_gone: "alert/bad-news",
  boat_called_off: "alert/bad-news",
  airlift_returned: "alert/bad-news",
  airlift_carrier_gone: "alert/bad-news",
  airlift_taken: "alert/bad-news",
  assault_grounded: "alert/bad-news",
  landing_beach_lost: "alert/bad-news",
  landing_no_more_planes: "alert/bad-news",
  landing_called_off: "alert/bad-news",
  attack_closed_flood: "alert/bad-news",
  attack_closed_sandstorm: "alert/bad-news",
  attack_closed_fire: "alert/bad-news",
  bomber_no_base: "alert/bad-news",
  bomber_target_taken: "alert/bad-news",
  ships_aground: "alert/bad-news",
  // Turned down, whatever the engine files it under.
  airlift_grounded: "ui/refuse",
  peace_spares: "ui/refuse",
};
/** An order the engine turned down after all. */
export const REFUSED = "influence_refused_";

/** The same, only for what wasn't seen happening: a sight says it better. */
export const UNSEEN: Readonly<Record<string, SoundEffect>> = {
  emp_missile_hit: "alert/bad-news",
  emp_missile_hit_city: "alert/bad-news",
  emp_missile_shot_down: "alert/bad-news",
  atom_bomb_shot_down: "alert/bad-news",
  hydrogen_bomb_shot_down: "alert/bad-news",
  mirv_warhead_shot_down: "alert/bad-news",
  bomber_shot_down: "alert/bad-news",
  transport_plane_shot_down: "alert/bad-news",
  unit_destroyed: "alert/bad-news",
  unit_destroyed_by: "alert/bad-news",
  boat_sunk_with: "alert/bad-news",
};

export const WORLD: Record<WorldEventKind, SoundEffect> = {
  [WorldEventKind.Pirates]: "world/pirates",
  [WorldEventKind.SeaStorm]: "world/sea-storm",
  [WorldEventKind.Hurricane]: "world/hurricane",
  [WorldEventKind.Heatwave]: "world/heatwave",
  [WorldEventKind.Drought]: "world/drought",
  [WorldEventKind.Flood]: "world/flood",
  [WorldEventKind.GreatCold]: "world/great-cold",
  [WorldEventKind.Earthquake]: "world/earthquake",
  [WorldEventKind.Volcano]: "world/volcano",
  [WorldEventKind.ForestFire]: "world/forest-fire",
  [WorldEventKind.ResourceBoom]: "world/boom",
  [WorldEventKind.MarketCrash]: "world/crash",
  [WorldEventKind.Epidemic]: "world/epidemic",
  [WorldEventKind.PortStrike]: "world/strike",
  [WorldEventKind.Tsunami]: "world/tsunami",
  [WorldEventKind.Sandstorm]: "world/sandstorm",
  [WorldEventKind.SeaIce]: "world/sea-ice",
  [WorldEventKind.Coup]: "world/coup",
  [WorldEventKind.NewDeposit]: "world/deposit",
  [WorldEventKind.Locusts]: "world/locusts",
};

/** Places among the countries worth a fanfare the first time, and how often
 *  mine is looked at, in ticks. */
const RANKS = [10, 5, 3, 1];
const RANK_EVERY = 20;
/** The end is near when somebody has this share of the land it takes to win,
 *  or when this is all I have left of the most I ever had. */
const NEAR_WIN = 0.85;
const NEAR_FALL = 0.25;
/** Everyone starts level: no rank means anything before this. */
const RANK_FROM_S = 90;

/** The fireworks of a victory over the map, in ticks: from the moment the last
 *  scene is over (it has its own) to their end, as in EffectsDirector. And the
 *  ticks between two that are heard. */
const SHOW_TICKS = VICTORY.ends * 10;
const SHOW_FROM = VICTORY.opens * 10;
const ROCKET_EVERY = 9;

function hull(unit: UnitView): number {
  if (!unit.hasHealth()) return 0;
  const share = unit.health() / unit.maxHealth();
  return share >= 1 ? 5 : Math.ceil(share * 4);
}

/** Switched off by an EMP missile; a bridge is shut by a strike too. */
function isOff(unit: UnitView): boolean {
  return unit.type() === UnitType.MilitaryBridge
    ? unit.isConverting()
    : unit.isDisabled();
}

/** A cyberattack has the whole country in the dark. */
function isCut(owner: PlayerView): boolean {
  const under = owner.influence?.()?.on ?? [];
  return under.some((i) => i.kind === "cyberattack");
}

/** What was last known of a unit, to hear it change. */
interface Known {
  type: UnitType;
  owner: number;
  level: number;
  up: boolean;
  /** Quarters of its health left, and one more while it is whole. */
  hull: number;
  station: boolean;
  building: boolean;
  /** Out of the line, on its way to be mended. */
  retreats: boolean;
}

/**
 * The field: what the units and the news of a tick sound like, and where from
 * (sound/Ear.ts). What the player orders is in OrderSoundController, what
 * lasts in AmbienceController and FrontSoundController.
 */
export class SoundEffectController implements Controller {
  private readonly known = new Map<number, Known>();
  /** Bombs in the air whose omen hasn't been heard. */
  private readonly coming = new Set<number>();
  /** A building lost in this tick, one of mine if there is any. */
  private ruin: { tile: TileRef; mine: boolean } | null = null;
  /** A great bomb fell in this tick, on me or from me, or between others. */
  private razed = { mine: false, others: false };
  /** Merchants that aren't their first owner's any more. */
  private readonly prizes = new Set<number>();
  /** What I have destroyed in this tick. */
  private readonly kills = new Set<number>();
  /** Buildings an EMP missile has switched off. */
  private readonly dark = new Set<number>();
  /** Those of them that went off with a whole country, and come back with it:
   *  that has a sound of its own (InfluenceSoundController). */
  private readonly cut = new Set<number>();
  /** A bridge that breaks, and when it is heard. */
  private wreck: { tile: TileRef; mine: boolean; tick: number } | null = null;
  /** What I have just had pulled down: no ruin, only rubble. */
  private readonly sold = new Set<number>();
  private readonly last = new Map<string, number>();
  /** Troops at sea or in the air on their way to somebody else's land, and
   *  whether it is mine. */
  private readonly assaults = new Map<number, boolean>();
  private drops: { tick: number; tile: TileRef }[] = [];
  /** `tile`: where the last warhead fell, one in view if there was any, one
   *  that touches me before all. */
  private raid: {
    n: number;
    tick: number;
    tile: TileRef;
    seen: boolean;
    mine: boolean;
  } | null = null;
  private me: PlayerView | null = null;
  /** What was there when this began (a saved game) isn't news. */
  private primed = false;
  private spawning = false;
  /** Best rank already celebrated. */
  private rank = Infinity;
  private mostLand = 0;
  private show = 0;

  constructor(
    private readonly game: GameView,
    private readonly eventBus: EventBus,
    private readonly ear: Ear,
  ) {}

  init(): void {
    this.eventBus.on(SendDeleteUnitIntentEvent, this.onDelete);
    this.eventBus.on(DangerEvent, this.onDanger);
  }

  dispose(): void {
    this.eventBus.off(SendDeleteUnitIntentEvent, this.onDelete);
    this.eventBus.off(DangerEvent, this.onDanger);
  }

  private onDelete = (e: SendDeleteUnitIntentEvent): void => {
    this.sold.add(e.unitId);
  };

  private onDanger = ({ threat, side }: DangerEvent): void => {
    const finer = FINER[key(threat.said ?? "")];
    if (finer === null) return;
    this.emit(finer ?? ALARMS[threat.kind], { pan: side * ALARM_WIDEST });
  };

  tick(): void {
    const updates = this.game.updatesSinceLastTick();
    if (!updates) return;
    this.me = this.game.myPlayer();
    this.kills.clear();
    for (const k of updates[GameUpdateType.Kill] ?? []) {
      if (k.by === this.me?.smallID()) this.kills.add(k.unit);
    }
    for (const u of updates[GameUpdateType.Unit] ?? []) {
      if (TRAFFIC.has(u.unitType)) {
        this.prize(u);
        if (u.isActive) continue;
      }
      const unit = this.game.unit(u.id);
      if (unit !== undefined) this.handleUnit(unit);
    }
    this.falls();
    this.lights();
    this.omens();
    this.endOfRaid();
    this.news(updates);
    this.climb();
    this.fireworks(updates);
    this.primed = true;
    this.spawning = this.game.inSpawnPhase();
  }

  /** A merchant that is taken: its colours come down, others go up. */
  private prize(u: UnitUpdate): void {
    if (!u.isActive) {
      this.prizes.delete(u.id);
      return;
    }
    if (u.lastOwnerID === undefined || u.lastOwnerID === u.ownerID) return;
    if (this.prizes.has(u.id)) return;
    this.prizes.add(u.id);
    // A save that opens brings those of long ago. Whoever loses it reads it in
    // the news (NEWS).
    const mine = u.ownerID === this.me?.smallID();
    if (!this.primed || !this.due("prize", mine)) return;
    this.told("war/prize", u.pos, mine, { least: 0.5 });
  }

  /** A country that enters the first ten, five, three, or leads. */
  private climb(): void {
    const me = this.me;
    if (me === null || !me.isAlive()) return;
    if (this.game.ticks() % RANK_EVERY !== 0) return;
    if (this.game.elapsedGameSeconds() < RANK_FROM_S) return;
    const land = me.numTilesOwned();
    let rank = 1;
    let most = land;
    for (const p of this.game.playerViews()) {
      if (p === me || p.numTilesOwned() <= land) continue;
      rank++;
      most = Math.max(most, p.numTilesOwned());
    }
    this.theEnd(land, most);
    const step = Math.min(...RANKS.filter((r) => rank <= r));
    // Where the game (or a save) starts is no feat.
    if (this.rank === Infinity) this.rank = Math.min(step, 100);
    if (step >= this.rank) return;
    this.rank = step;
    this.emit("state/great-power");
  }

  /** The music of the end is on time only if its files are there before. */
  private theEnd(land: number, most: number): void {
    this.mostLand = Math.max(this.mostLand, land);
    const { game } = this;
    if (game.gameOver()) return;
    const all = game.numLandTiles() - game.numTilesWithFallout();
    const needed = game
      .config()
      .percentageTilesOwnedToWin(game.elapsedGameSeconds());
    const won = (most / all) * 100 >= needed * NEAR_WIN;
    if (won && most === land) {
      preloadCue("state/victory");
      preloadCue("state/victory-scene");
    } else if (won || land < this.mostLand * NEAR_FALL) {
      preloadCue("state/defeat");
      preloadCue("state/defeat-scene");
    }
  }

  private fireworks(updates: GameUpdates): void {
    if ((updates[GameUpdateType.Win] ?? []).length > 0) this.show = SHOW_TICKS;
    if (this.show === 0) return;
    this.show--;
    if (this.show > SHOW_TICKS - SHOW_FROM) return;
    if (this.show % ROCKET_EVERY !== 0) return;
    this.emit("world/fireworks", {
      gain: 0.35 + 0.4 * Math.random(),
      pan: Math.random() * 1.2 - 0.6,
    });
  }

  // ---------------------------------------------------------------- units

  private handleUnit(unit: UnitView): void {
    const id = unit.id();
    const type = unit.type();
    const was = this.known.get(id);
    if (!unit.isActive()) {
      this.known.delete(id);
      this.coming.delete(id);
      this.onGone(unit);
      this.sold.delete(id);
      this.assaults.delete(id);
      return;
    }
    if (type === UnitType.FighterJet) this.dogfight(unit);
    else if (
      type === UnitType.TransportShip ||
      type === UnitType.TransportPlane
    ) {
      this.noteAssault(unit);
    }
    if (was === undefined && unit.createdAt() === this.game.ticks()) {
      this.onCreated(unit);
    }
    if (!PLACES.has(type) && !SHIPS.has(type) && type !== UnitType.Bomber) {
      return;
    }
    const now: Known = {
      type,
      owner: unit.owner().smallID(),
      level: unit.level(),
      up: unit.targetable(),
      hull: hull(unit),
      station: unit.hasTrainStation(),
      // Out of service isn't back on the scaffolding.
      building: unit.isUnderConstruction() && !unit.isConverting(),
      retreats: isRetreating(unit),
    };
    this.known.set(id, now);
    if (isOff(unit) && !this.dark.has(id)) {
      this.dark.add(id);
      if (type === UnitType.MilitaryBridge) {
        // Taken over, it is out of service too: that isn't a blow.
        if (unit.isDisabled()) this.bridge("bridge/shut", unit);
        else if (was?.owner === now.owner) this.bridge("bridge/struck", unit);
      } else if (isCut(unit.owner())) {
        this.cut.add(id);
      } else {
        const mine = this.isMine(unit);
        if (this.due("power", mine)) {
          this.told("build/off", unit.tile(), mine, { least: 0.4 });
        }
      }
    }
    if (was !== undefined) this.onChanged(unit, was, now);
  }

  /** Whose beach it is has to be known before it is taken. */
  private noteAssault(unit: UnitView): void {
    const to = unit.targetTile();
    if (to === undefined || this.assaults.has(unit.id())) return;
    const there = this.game.owner(to);
    if (there.isPlayer() && there !== unit.owner()) {
      this.assaults.set(unit.id(), there === this.me);
    }
  }

  private dogfight(unit: UnitView): void {
    if ((this.game.ticks() + unit.id()) % BURST_EVERY !== 0) return;
    const id = unit.targetUnitId();
    const prey = id === undefined ? undefined : this.game.unit(id);
    if (prey === undefined || !prey.isActive()) return;
    const tile = unit.tile();
    const mine = this.isMine(unit) || this.isMine(prey);
    if (
      this.game.euclideanDistSquared(tile, prey.tile()) > DOGFIGHT ** 2 ||
      this.ear.at(tile, { size: SIZE["war/gun-burst"] }) === null ||
      !this.due("burst", mine)
    ) {
      return;
    }
    this.told("war/gun-burst", tile, mine);
  }

  private isMine(unit: UnitView): boolean {
    return this.me !== null && unit.owner() === this.me;
  }

  /** Mine, or sent against me or against something of mine. */
  private concernsMe(unit: UnitView): boolean {
    if (this.isMine(unit)) return true;
    const id = unit.targetUnitId();
    const prey = id === undefined ? undefined : this.game.unit(id);
    if (prey !== undefined && this.isMine(prey)) return true;
    const to = unit.targetTile();
    if (to === undefined) return false;
    const reach = REACHES[unit.type()];
    return reach === undefined
      ? this.me !== null && this.game.owner(to) === this.me
      : touchesMe(this.game, to, reach);
  }

  private onCreated(unit: UnitView): void {
    const type = unit.type();
    const tile = unit.tile();
    const mine = this.isMine(unit);
    const bomb = BOMBS[type];
    if (bomb !== undefined) {
      const onMe = !mine && this.concernsMe(unit);
      // The land under it may be mine by the time it falls: the omen looks
      // again.
      if (bomb.omen !== undefined) this.coming.add(unit.id());
      // A bomber's load appears right over what it falls on.
      if (unit.targetTile() === tile) {
        this.told("war/bomb-stick", tile, mine || onMe, { least: 0.5 });
        return;
      }
      if (!mine && !onMe && NUCLEAR[type] !== undefined) return;
      // A salvo has already answered the order (order/op-salvo).
      const answers = mine && type !== UnitType.CruiseMissile;
      this.told(bomb.launch, tile, mine || onMe, {
        least: mine ? 0.8 : 0,
        always: answers ? ANSWER : 0,
      });
      if (!mine && !onMe) return;
      // These have to be ready to the tenth of a second.
      if (bomb.omen !== undefined) preloadCue(bomb.omen.cue);
      preloadCue(bomb.hit);
      if (type === UnitType.MIRV) {
        preloadCue("war/mirv-lance");
        preloadCue("war/mirv-end");
      }
      return;
    }
    switch (type) {
      case UnitType.SAMMissile:
        this.told("war/sam-launch", tile, this.concernsMe(unit), {
          least: 0.3,
        });
        return;
      case UnitType.Shell:
        this.told(this.shot(unit), tile, mine || this.isBesideMe(tile));
        return;
      case UnitType.FighterJet:
        this.told(
          this.leaves(unit, UnitType.AircraftCarrier)
            ? "war/catapult"
            : "war/jet-off",
          tile,
          mine,
        );
        return;
    }
    const built = BUILT[type];
    if (built !== undefined && mine) {
      this.heard(built, tile, { least: 0.7, always: ANSWER });
    }
  }

  /** Nobody says what a shell is fired at: next to a ship of mine, that is
   *  what I hear it as. */
  private isBesideMe(tile: TileRef, reach = AT_MY_SIDE): boolean {
    // Only for what can be seen: a late war fires all over the world.
    return this.ear.at(tile) !== null && myShipNear(this.game, tile, reach);
  }

  /** A coastal gun, a ship's, or its one round across a merchant's bow. */
  private shot(shell: UnitView): SoundEffect {
    if (this.leaves(shell, UnitType.CoastalBattery)) return "war/battery-shell";
    const { game } = this;
    const warns = game
      .nearbyUnits(shell.tile(), MUZZLE, UnitType.Warship)
      .some(({ unit }) => {
        const prey = unit.owner() === shell.owner() && unit.targetUnitId();
        return (
          typeof prey === "number" &&
          game.unit(prey)?.type() === UnitType.TradeShip
        );
      });
    return warns ? "war/warning-shot" : "war/shell";
  }

  /** Whether what has just appeared comes out of a `type`. */
  private leaves(unit: UnitView, type: UnitType): boolean {
    return this.game.nearbyUnits(unit.tile(), MUZZLE, type).length > 0;
  }

  private onChanged(unit: UnitView, was: Known, now: Known): void {
    const mine = this.isMine(unit);
    const tile = unit.tile();
    if (was.owner !== now.owner && PLACES.has(now.type)) {
      if (mine && this.due("hands"))
        this.heard("build/captured", tile, { least: 0.6 });
      else if (was.owner === this.me?.smallID() && this.due("hands")) {
        this.heard("build/lost", tile, { least: 0.6 });
      }
      return;
    }
    // Both banks hear the last plank fall in place.
    if (now.type === UnitType.MilitaryBridge) {
      if (was.building && !now.building) this.bridge("bridge/open", unit);
      return;
    }
    // A city only takes two seconds.
    if (mine && was.building && !now.building && this.due("done")) {
      const town = now.type === UnitType.City;
      this.heard(town ? "build/town" : "build/done", tile, { least: 0.4 });
    }
    // What a new one does first is part of being built.
    if (this.game.ticks() - unit.createdAt() < NEW_TICKS) return;
    if (was.up !== now.up) {
      if (now.type === UnitType.Submarine) {
        const near = mine || this.isBesideMe(tile);
        this.told(now.up ? "war/surface" : "war/dive", tile, near);
      } else if (now.type === UnitType.Bomber && now.up) {
        this.told("war/bomber-off", tile, this.concernsMe(unit), {
          least: 0.4,
        });
      }
    }
    if (!mine) return;
    if (now.level > was.level && this.due("upgrade")) {
      const town = now.type === UnitType.City;
      const stage = STAGES.find((s) => now.level >= s.from);
      const rises = stage !== undefined && was.level < stage.from;
      const grows = town ? "build/town-grows" : "build/upgrade";
      const cue = rises && PLACES.has(now.type) ? stage.cue : grows;
      this.heard(cue, tile, { least: 0.7 });
    }
    if (now.retreats && !was.retreats && this.due("repair")) {
      this.heard("order/repair", tile, { least: 0.3 });
    }
    if (now.station && !was.station && this.due("station")) {
      this.heard("build/station", tile, { least: 0.6 });
    }
    // The first blow, then each quarter it loses: not every shell for an hour.
    if (SHIPS.has(now.type) && now.hull < was.hull && this.due("hull")) {
      this.heard("war/ship-hit", tile, { least: 0.3 });
    }
  }

  private onGone(unit: UnitView): void {
    const type = unit.type();
    const tile = unit.tile();
    // Mine, or by my hand.
    const mine = this.isMine(unit) || this.kills.has(unit.id());
    if (type === UnitType.MIRVWarhead) {
      if (unit.reachedTarget()) this.warhead(tile, mine);
      else {
        const near = mine || this.concernsMe(unit);
        if (this.due("salvo", near)) this.told("war/intercept", tile, near);
      }
      return;
    }
    const bomb = BOMBS[type];
    if (bomb !== undefined) {
      // A MIRV doesn't land: it opens.
      if (unit.reachedTarget() || type === UnitType.MIRV) {
        const to = type === UnitType.MIRV ? unit.targetTile() : undefined;
        const near =
          mine ||
          this.concernsMe(unit) ||
          touchesMe(this.game, to ?? tile, REACHES[type] ?? 0);
        if (bomb.razes === true) this.razed[near ? "mine" : "others"] = true;
        const far = NUCLEAR[type];
        if (!near && far !== undefined) {
          if (far !== null) this.rumble(far, tile);
          return;
        }
        // ...high above the land it is meant for: whoever watches that land
        // hears it as well as whoever watches the sky.
        const size = SIZE[bomb.hit];
        const at =
          to !== undefined && this.ear.at(tile, { size }) === null ? to : tile;
        const onMe =
          this.me !== null && this.game.owner(to ?? tile) === this.me;
        // The small one breaks nothing: what it does to me is news (UNSEEN).
        const small = type === UnitType.EmpMissile;
        const least = small ? (mine ? 0.5 : 0) : mine || onMe ? 0.8 : 0;
        this.told(bomb.hit, at, near, { least });
      } else {
        const stopped =
          type === UnitType.EmpMissile ? "war/emp-stopped" : "war/intercept";
        this.told(stopped, tile, mine || this.concernsMe(unit), {
          least: mine ? 0.5 : 0,
        });
      }
      return;
    }
    if (this.sold.has(unit.id())) {
      const bridge = type === UnitType.MilitaryBridge;
      this.heard(bridge ? "bridge/pulled" : "build/sell", tile, {
        least: 0.7,
        always: ANSWER,
      });
      return;
    }
    if (type === UnitType.MilitaryBridge) {
      const bank = mine || this.concernsMe(unit);
      if (this.wreck === null || (bank && !this.wreck.mine)) {
        this.wreck = { tile, mine: bank, tick: this.game.ticks() };
      }
      return;
    }
    if (PLACES.has(type)) {
      if (this.ruin === null || (mine && !this.ruin.mine)) {
        this.ruin = { tile, mine };
      }
      return;
    }
    const lost = LOST[type];
    if (lost !== undefined) {
      this.told(lost, tile, mine || this.isBesideMe(tile), {
        least: mine ? 0.6 : 0,
      });
      return;
    }
    switch (type) {
      case UnitType.FighterJet:
        this.told("war/plane-falls", tile, mine, { least: 0.2 });
        return;
      case UnitType.Bomber:
        // On the ground it goes with its airport.
        if (unit.targetable()) {
          this.told("war/bomber-falls", tile, mine || this.concernsMe(unit), {
            least: 0.5,
          });
        }
        return;
      case UnitType.Shell: {
        if (!unit.reachedTarget()) return;
        const near = mine || this.isBesideMe(tile, CLOSE_CALL);
        if (this.due("shellHit", near)) {
          this.told("war/shell-hit", tile, near);
        }
        return;
      }
      case UnitType.TransportShip:
      case UnitType.TransportPlane: {
        const ship = type === UnitType.TransportShip;
        const to = unit.targetTile();
        const lost =
          to !== undefined &&
          this.game.euclideanDistSquared(tile, to) > ARRIVED ** 2;
        const assault = this.assaults.get(unit.id());
        // Ashore, the beach may have changed hands already.
        const near = mine || assault === true || this.concernsMe(unit);
        const source = { least: 0.5 };
        if (lost) {
          const cue = ship ? "war/ship-sinks" : "war/bomber-falls";
          this.told(cue, tile, near, source);
        } else if (ship) {
          const cue = assault === undefined ? "war/beach" : "war/landing";
          this.told(cue, tile, near, source);
        } else this.drop(tile, near);
        return;
      }
    }
  }

  private drop(tile: TileRef, mine: boolean): void {
    const tick = this.game.ticks();
    this.drops = this.drops.filter((d) => tick - d.tick < DROP_TICKS);
    const joins = this.drops.some(
      (d) => this.game.euclideanDistSquared(d.tile, tile) <= DROP_WIDE ** 2,
    );
    this.drops.push({ tick, tile });
    const cue = joins ? "war/paradrop" : "war/airdrop";
    this.told(cue, tile, mine, { least: 0.5 });
  }

  /** A building falls: with a great bomb, the bomb is what is heard. */
  private falls(): void {
    const { ruin, razed, wreck } = this;
    this.ruin = null;
    this.razed = { mine: false, others: false };
    const tick = this.game.ticks();
    if (wreck !== null) {
      if (razed.mine) wreck.tick = tick + SINKS_AFTER;
      if (tick >= wreck.tick) {
        this.wreck = null;
        this.told("bridge/broken", wreck.tile, wreck.mine, { least: 0.6 });
      }
    }
    if (ruin === null) return;
    const { tile, mine } = ruin;
    // A bomb somewhere else hides nothing of what I lose.
    if (razed.mine || (razed.others && !mine)) return;
    if (!this.due("ruin", mine)) return;
    this.told("build/destroyed", tile, mine, { least: 0.5 });
    // What stood around it goes down for five seconds: once for a whole town.
    if (this.due("rubble", mine)) this.told("build/rubble", tile, mine);
  }

  /** What a bridge does, for whoever holds one of its banks and whoever
   *  looks: the way opens or shuts for both. */
  private bridge(cue: SoundEffect, unit: UnitView): void {
    const to = unit.targetTile();
    const mine =
      this.isMine(unit) ||
      (this.me !== null && to !== undefined && this.game.owner(to) === this.me);
    if (!mine && !this.due("bridge")) return;
    this.told(cue, unit.tile(), mine, { least: 0.6 });
  }

  /** No update comes when a building's current does: it is looked at. */
  private lights(): void {
    for (const id of this.dark) {
      const unit = this.game.unit(id);
      if (unit?.isActive() && isOff(unit)) continue;
      this.dark.delete(id);
      if (this.cut.delete(id)) continue;
      if (unit?.isActive() && unit.type() === UnitType.MilitaryBridge) {
        this.bridge("bridge/reopen", unit);
        continue;
      }
      // Taken or struck meanwhile, it still doesn't work.
      if (!unit?.isActive() || unit.isConverting()) continue;
      const mine = this.isMine(unit);
      if (!this.due("power", mine)) continue;
      this.told("build/on", unit.tile(), mine, { least: 0.4 });
    }
  }

  // ---------------------------------------------------------------- bombs

  private warhead(tile: TileRef, sent: boolean): void {
    this.raid ??= { n: 0, tick: 0, tile, seen: false, mine: false };
    const { raid } = this;
    raid.n++;
    raid.tick = this.game.ticks();
    const reach = REACHES[UnitType.MIRVWarhead]!;
    const mine = sent || touchesMe(this.game, tile, reach);
    if (mine && !raid.mine) {
      raid.mine = true;
      raid.seen = false;
      raid.tile = tile;
    }
    const size = SIZE["war/mirv-lance"];
    if (raid.mine !== mine || this.ear.at(tile, { size }) === null) return;
    raid.tile = tile;
    raid.seen = true;
    if (mine && this.due("warhead")) {
      this.heard("war/mirv-lance", tile, {}, LANCE_FROM);
    }
  }

  private endOfRaid(): void {
    const r = this.raid;
    if (r === null || this.game.ticks() - r.tick < RAID_OVER_TICKS) return;
    this.raid = null;
    if (r.n < RAID_LEAST) return;
    if (r.mine) this.heard("war/mirv-end", r.tile, { least: r.seen ? 0.7 : 0 });
    else this.rumble("war/mirv-end", r.tile);
  }

  /** A nuclear weapon between others, somewhere on Earth. */
  private rumble(cue: keyof typeof RUMBLES, tile: TileRef): void {
    const at = this.ear.at(tile, { size: SIZE[cue], carries: CARRIES[cue] });
    if (at === null || at.gain < RUMBLE_LEAST || !this.due("rumble")) return;
    this.emit(cue, {
      gain: at.gain * RUMBLES[cue],
      pan: at.pan,
      far: RUMBLE_FAR,
      others: true,
    });
  }

  /** A bomb whose shadow falls on its target: the air tightens until the
   *  blow, so the sound starts late rather than end late. */
  private omens(): void {
    for (const id of this.coming) {
      const unit = this.game.unit(id);
      const omen = unit && BOMBS[unit.type()]?.omen;
      const to = unit?.targetTile();
      if (unit === undefined || omen === undefined || to === undefined) {
        this.coming.delete(id);
        continue;
      }
      const at = unit.tile();
      const step = Math.sqrt(
        this.game.euclideanDistSquared(at, unit.lastTile()),
      );
      if (step === 0) continue;
      const left =
        Math.sqrt(this.game.euclideanDistSquared(at, to)) /
        step /
        TICKS_A_SECOND;
      if (left > omen.seconds) continue;
      this.coming.delete(id);
      if (left < omen.seconds * 0.3) continue;
      // The air only tightens over what is mine, or what I aim at.
      if (!this.concernsMe(unit)) continue;
      this.heard(omen.cue, to, {}, omen.seconds - left);
    }
  }

  // ----------------------------------------------------------------- news

  private news(updates: GameUpdates): void {
    if (
      this.spawning &&
      (updates[GameUpdateType.SpawnPhaseEnd] ?? []).length > 0
    ) {
      this.emit("state/game-start");
    }
    for (const w of updates[GameUpdateType.WorldEvent] ?? []) {
      // Its cable is heard as it is printed (hud/layers/EventsDisplay.ts).
      if (w.phase !== WorldEventPhase.Strike) continue;
      const kind = w.kind as WorldEventKind;
      const cue = WORLD[kind];
      if (w.radius === 0) this.emit(cue);
      else if (!worldEventTouchesMe(this.game, w)) {
        this.told(cue, w.tile, false, { size: w.radius });
      } else {
        const seasonal = WORLD_EVENTS[kind].seasonal === true;
        const carries = CARRIES[cue] ?? (seasonal ? 0 : WORLD_CARRIES);
        this.heard(cue, w.tile, { size: w.radius, carries });
      }
    }
    const me = this.me;
    if (me === null) return;
    const mine = me.smallID();
    const id = me.id();

    for (const c of updates[GameUpdateType.ConquestEvent] ?? []) {
      if (c.conquerorId !== id) continue;
      const type = this.game.player(c.conqueredId).type();
      if (type === PlayerType.Human) this.emit("state/person-falls");
      else if (type === PlayerType.Nation) this.emit("state/nation-falls");
      else this.emit("state/gold");
    }
    for (const d of updates[GameUpdateType.DisplayEvent] ?? []) {
      if (d.playerID !== mine) continue;
      const message = key(d.message);
      const news = NEWS[message] ?? this.unseen(d);
      if (news !== undefined) this.emit(news);
      else if (message === "boat_shelled") this.shelled(d);
      else if (
        d.messageType === MessageType.ATTACK_FAILED ||
        message.startsWith(REFUSED)
      ) {
        this.emit("ui/refuse");
      }
    }
    for (const d of updates[GameUpdateType.DonateEvent] ?? []) {
      if (d.recipientId === id) this.emit("state/gift-in");
      else if (d.senderId === id) this.emit("state/gift-out");
    }
    for (const e of updates[GameUpdateType.EmbargoEvent] ?? []) {
      if (e.playerID !== mine && e.embargoedID !== mine) continue;
      // A war closes one border after the other: the first one says it.
      if (!this.due("embargo")) continue;
      this.emit(e.event === "start" ? "state/embargo" : "state/embargo-end");
    }
    for (const { emoji } of updates[GameUpdateType.Emoji] ?? []) {
      if (emoji.senderID === mine) continue;
      if (emoji.recipientID === mine || emoji.recipientID === AllPlayers) {
        this.emit("state/emoji");
      }
    }
    for (const a of updates[GameUpdateType.AllianceExpired] ?? []) {
      if (a.player1ID === mine || a.player2ID === mine) {
        this.emit("state/alliance-over");
      }
    }
    // Trade pays all the time: a coin only for whoever is looking.
    for (const b of updates[GameUpdateType.BonusEvent] ?? []) {
      if (b.player !== id || b.gold <= 0) continue;
      const near = this.ear.at(b.tile);
      if (near === null || near.gain < 0.7) continue;
      if (!coinsDue(this.game.ticks())) break;
      this.emit("state/gold", { gain: near.gain * 0.5, pan: near.pan });
    }
  }

  /** A coast fires at one of my boats, and doesn't sink it. */
  private shelled({ unitID }: DisplayMessageUpdate): void {
    const boat = unitID === undefined ? undefined : this.game.unit(unitID);
    if (boat === undefined || !this.due("hull")) return;
    this.heard("war/ship-hit", boat.tile(), { least: 0.5 });
  }

  private unseen(d: DisplayMessageUpdate): SoundEffect | undefined {
    const cue = UNSEEN[key(d.message)];
    if (cue === undefined) return undefined;
    const unit = d.unitID === undefined ? undefined : this.game.unit(d.unitID);
    const tile = d.focusTile ?? unit?.tile();
    return tile === undefined || this.ear.at(tile) === null ? cue : undefined;
  }

  // -------------------------------------------------------------- helpers

  /** What happens between others takes no turn of mine. */
  private due(what: keyof typeof EVERY, mine = true): boolean {
    const tick = this.game.ticks();
    const turn = mine ? what : `${what} (others)`;
    if (tick - (this.last.get(turn) ?? -Infinity) < EVERY[what]) return false;
    this.last.set(turn, tick);
    return true;
  }

  /** Heard from `source` when it touches me, else only as a murmur. */
  private told(
    cue: SoundEffect,
    tile: TileRef,
    mine: boolean,
    source: Source = {},
  ): void {
    if (mine) return this.heard(cue, tile, source);
    const { size = SIZE[cue] } = source;
    const at = this.ear.at(tile, { size, others: true });
    if (at === null) return;
    const great = cueWeight(cue) === 2 ? GREAT_OTHERS : 1;
    this.emit(cue, { ...at, gain: at.gain * great });
  }

  private heard(
    cue: SoundEffect,
    tile: TileRef,
    source: Source = {},
    from = 0,
  ): void {
    const at = this.ear.at(tile, {
      size: SIZE[cue],
      carries: CARRIES[cue],
      ...source,
    });
    // Far wars rumble, they don't drum.
    if (at?.far !== undefined && !this.due("thunder")) return;
    if (at !== null) this.emit(cue, from > 0.05 ? { ...at, from } : at);
  }

  private emit(
    cue: SoundEffect,
    options?: PlaySoundEffectEvent["options"],
  ): void {
    // Joining late or coming back, the past goes by in a second: silently.
    if (!this.primed || this.game.isCatchingUp()) return;
    this.eventBus.emit(new PlaySoundEffectEvent(cue, options));
  }
}
