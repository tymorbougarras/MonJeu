import type { OfIconName } from "../components/OfIcon";

/** The names of severityColors (Utils.ts) a line can take. */
export type EventTone = "fail" | "warn" | "success" | "info";

/** What a line of the feed says beside its words. */
export interface EventLook {
  /** Replaces the icon of the message's type. */
  icon?: OfIconName;
  /** Good, bad, a warning: replaces the tone of the message's type. */
  tone?: EventTone;
  /** In the large block, or the small one, whatever the type says. */
  important?: boolean;
}

const good = (icon?: OfIconName): EventLook => ({ icon, tone: "success" });
const bad = (icon?: OfIconName): EventLook => ({ icon, tone: "fail" });
const warn = (icon?: OfIconName): EventLook => ({ icon, tone: "warn" });
const plain = (icon?: OfIconName): EventLook => ({ icon, tone: "info" });
/** Someone acts on my country: never lost among the small news. */
const againstMe = (icon: OfIconName): EventLook => ({
  icon,
  tone: "fail",
  important: true,
});

/**
 * One message type covers news of every kind: an influence I suffer and one I
 * won, a harvest and a drought. Each message says here which it is, so its
 * icon and its colour tell it before it is read.
 * Keys are those of `events_display` in the language files.
 */
const LOOKS: Readonly<Record<string, EventLook>> = {
  // Influences.
  bounty_on_you: againstMe("inf-bounty"),
  embargo_on_you: againstMe("inf-embargo"),
  embargo_on_you_oil: againstMe("inf-embargo"),
  cyberattack_on_you: againstMe("inf-cyberattack"),
  guerrilla_on_you: againstMe("inf-guerrilla"),
  mercenaries_on_you: againstMe("inf-mercenaries"),
  bounty_posted: plain("inf-bounty"),
  bounty_won: good("inf-bounty"),
  bounty_unclaimed: plain("inf-bounty"),
  embargo_over: good("trade"),
  embargo_well_lost: bad("oil-well"),
  embargo_well_works: good("oil-well"),
  grounded_fleet: warn("inf-embargo"),
  grounded_bombers: warn("inf-embargo"),
  grounded_planes: warn("inf-embargo"),
  cyberattack_over: good("bolt"),
  mobilization_over: plain("inf-mobilization"),
  guerrilla_won: good("inf-guerrilla"),
  guerrilla_chased: good("inf-guerrilla"),
  guerrilla_broken: bad("inf-guerrilla"),
  guerrilla_lost: bad("inf-guerrilla"),
  guerrilla_land_gone: plain("inf-guerrilla"),
  guerrilla_peace: plain("inf-guerrilla"),
  mercenaries_beaten: good("inf-mercenaries"),
  mercenaries_left: good("inf-mercenaries"),
  mercenaries_done: plain("inf-mercenaries"),
  mercenaries_lost: bad("inf-mercenaries"),
  mercenaries_unpaid: warn("inf-mercenaries"),
  mercenaries_never_came: warn("inf-mercenaries"),
  mercenaries_refunded: plain("inf-mercenaries"),
  influence_refused_closed_ground: warn("cat-influence"),
  // Peace: only a signed one is good news.
  peace_offer: plain(),
  peace_refused: bad(),
  peace_refused_because: bad(),
  peace_expired: plain(),
  peace_over: warn(),
  peace_faded: good(),
  peace_nukes_cancelled: good(),
  // Seasons and the sky.
  harvest: good("grain-fields"),
  harvest_ruined_drought: bad("drought"),
  harvest_ruined_flood: bad("flood"),
  harvest_ruined_forest_fire: bad("fire-wild"),
  harvest_ruined_locusts: bad("beetle"),
  sites_stopped_drought: warn("drought"),
  sites_stopped_flood: warn("flood"),
  sites_stopped_forest_fire: warn("fire-wild"),
  sites_stopped_locusts: warn("beetle"),
  buildings_shaken: bad("quake"),
  buildings_flooded: bad("waves"),
  coup_lost: bad("barricade"),
  monsoon: warn("rain"),
  monsoon_soon_amazon: warn("rain"),
  monsoon_soon_asia: warn("rain"),
  monsoon_ends: good("sun"),
  ice_front: warn("snowflake"),
  ice_front_ends: warn("snowflake"),
  ice_gave_way: bad("snowflake"),
  river_front: warn("river"),
  river_front_ends: warn("river"),
  ships_freed: good("warship"),
  ships_icebound: warn("snowflake"),
  ships_aground: warn("river"),
  attack_closed_fire: warn("fire-wild"),
  attack_closed_flood: warn("flood"),
  attack_closed_sandstorm: warn("wind"),
  boat_sea_frozen: warn("snowflake"),
  boat_river_dry: warn("river"),
  boat_through_hurricane: warn("hurricane"),
  boat_through_storm: warn("storm"),
  boat_waits_hurricane: plain("hurricane"),
  boat_waits_storm: plain("storm"),
  ship_through_hurricane: warn("hurricane"),
  ship_through_storm: warn("storm"),
  ships_aside_hurricane: plain("hurricane"),
  ships_aside_storm: plain("storm"),
  airlift_grounded: warn("storm"),
  // Who comes, and with what.
  army_massing: { icon: "troops", tone: "warn" },
  salvo_incoming: { icon: "submarine" },
  landing_incoming: { icon: "landing" },
  assault_incoming: { icon: "assault" },
  airlift_incoming: { icon: "airlift" },
  bombers_incoming: { icon: "bomber" },
  enemy_carrier_near: { icon: "carrier" },
  bridge_toward_you: { icon: "military-bridge" },
  // My own forces.
  attack_crushed: bad("troops"),
  attack_cut_off: warn("troops"),
  attack_front_gone: plain("troops"),
  attack_spent: plain("troops"),
  attack_stopped: warn("troops"),
  attack_too_many_fronts: warn("troops"),
  troops_trapped: bad("troops"),
  boat_troops_marching: plain("troops"),
  boat_called_off: warn("landing"),
  boat_no_way: warn("landing"),
  carrier_back_in_service: good("carrier"),
  carrier_out_of_service: warn("carrier"),
  carrier_driven_back: warn("carrier"),
  warship_driven_back: warn("warship"),
  warship_kept_back: warn("warship"),
  warship_goes_to_mend: warn("warship"),
  warship_repairs_first: warn("warship"),
  submarine_heard: warn("submarine"),
  fleet_war_over: plain("fleet-order"),
  landing_guns_hold: warn("landing"),
  passage_toll: bad("trade-ship"),
  port_held: bad("port"),
  gun_held: bad("coastal-battery"),
  fleet_without_port: { icon: "warship", tone: "warn", important: true },
  fleet_scuttled: bad("warship"),
  enemy_fleet_scuttled: good("warship"),
  boat_sunk_with: bad("boat"),
  bridgehead_opened: good("assault"),
  bridgehead_lost: bad("assault"),
  assault_away: good("assault"),
  assault_grounded: warn("assault"),
  airlift_taken: warn("airlift"),
  landing_repelled: bad("landing"),
  landing_beach_lost: bad("landing"),
  landing_guns_silenced: good("coastal-battery"),
  landing_guns_lost: bad("coastal-battery"),
  blockade_holds: good("fleet-order"),
  holds_port: good("submarine"),
  holds_gun: good("submarine"),
  port_blockaded: bad("port"),
  salvo_report: good("salvo"),
  salvo_suffered: bad("salvo"),
  salvo_sunk: bad("submarine"),
  bomb_report: good("bomber"),
  bomb_suffered: bad("bomber"),
  bomber_shot_down: bad("bomber"),
  bomber_no_base: bad("bomber"),
  bomber_target_taken: warn("bomber"),
  transport_plane_shot_down: bad("airlift"),
  trade_ship_captured: bad("trade-ship"),
  cargo_plane_captured: bad("plane"),
  emp_missile_landed: good("emp-missile"),
  emp_missile_shot_down: bad("emp-missile"),
  emp_missile_hit: bad("emp-missile"),
  emp_missile_hit_city: bad("emp-missile"),
  // What changes hands.
  building_taken: good("build"),
  buildings_taken: good("build"),
  building_lost: bad("ruin"),
  buildings_lost: bad("ruin"),
  pocket_taken: good("land"),
  pocket_lost: bad("land"),
  // Great moments.
  ship_named: good(),
  ship_sunk: good(),
  ship_lost: bad(),
  wonder_won: good(),
  wonder_won_more: good(),
  wonder_pays: good(),
  wonder_lost: bad(),
  wonder_lost_to: bad(),
};

const PREFIX = "events_display.";

/** The look of a message, from its key: none when its type says enough. */
export function eventLook(key: string | undefined): EventLook | undefined {
  if (key === undefined || !key.startsWith(PREFIX)) return undefined;
  return LOOKS[key.slice(PREFIX.length)];
}

/** For the test that no key here is a misspelt one. */
export const EVENT_LOOK_KEYS = Object.keys(LOOKS);
