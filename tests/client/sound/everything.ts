import { UnitType } from "@sovnation/engine-api/game/GameTypes";
import { type GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import type { Intent } from "@sovnation/engine-api/Schemas";
import type { BedName, SoundEffect } from "../../../src/client/sound/Sounds";

/**
 * Everything there is in the game, and what each thing sounds like: the rule
 * is that nothing is silent, unless a reason is written here. The types make a
 * new unit, order or key ask for its line; Everything.test.ts checks the rest,
 * and writes the table people read (SONS=… npx vitest …/Everything.test.ts).
 */

export type Sound = SoundEffect | BedName;

export interface Line {
  what: string;
  sounds: readonly Sound[];
  /** When it is heard, if it isn't plain. */
  when?: string;
  /** Why it has none, or none of its own. */
  why?: string;
}

const has = (what: string, sounds: readonly Sound[], when = ""): Line => ({
  what,
  sounds,
  when,
});
const none = (what: string, why: string): Line => ({ what, sounds: [], why });

type Order = Intent["type"];

/** What a player may order. */
export const ORDERS: Readonly<Record<Order, Line>> = {
  spawn: has("Choisir son point de départ", ["order/spawn"]),
  attack: has(
    "Attaquer un pays, prendre une terre libre",
    ["order/attack", "order/expand"],
    "un son pour un pays, un plus léger pour une terre libre",
  ),
  cancel_attack: has("Rappeler une attaque", ["order/retreat"]),
  boat: has("Envoyer un bateau de soldats", ["order/boat"]),
  cancel_boat: has("Rappeler un bateau", ["order/retreat"]),
  army: has(
    "Déplacer son armée (G)",
    [
      "order/march-few",
      "order/march-many",
      "order/halt",
      "order/clash",
      "order/defend",
    ],
    "des bottes tant que la touche est tenue, plus nombreuses avec l'armée, puis la halte ou le choc",
  ),
  garrison: has("Toute l'armée aux frontières (H)", ["order/rally"]),
  airlift: has("Pont aérien", ["order/airlift", "order/plane"]),
  coastal_strike: has("Opération : salve depuis la mer", ["order/op-salvo"]),
  bomb_run: has("Opération : bombardiers", ["order/op-bombers"]),
  saturation: has("Opération : saturation", ["order/op-saturation"]),
  landing: has("Opération : débarquement", ["order/op-landing"]),
  air_assault: has("Opération : assaut aéroporté", ["order/op-assault"]),
  move_warship: has("Donner un ordre à ses navires", ["order/ships"]),
  fleet_order: has("Confier une mission à sa flotte", ["order/ships"]),
  fleet_change: has("Rappeler les navires d'une mission", ["order/retreat"]),
  sink_ship: has("Couler un navire précis", ["order/ships"]),
  build_unit: has(
    "Construire",
    ["build/city", "ui/refuse"],
    "chaque bâtiment a le sien, voir plus bas ; un refus aussi",
  ),
  upgrade_structure: has(
    "Agrandir",
    ["build/town-grows", "build/upgrade", "build/stage-2", "build/stage-3"],
    "aux niveaux 3 et 6 : l'échafaudage, puis le bâtiment qui s'élève",
  ),
  delete_unit: has("Vendre", ["build/sell", "bridge/pulled"]),
  influence: has("Lancer une influence", ["order/influence"]),
  influence_stop: has("Renvoyer des mercenaires", ["order/retreat"]),
  allianceRequest: has("Demander une alliance", ["ui/confirm"]),
  allianceExtension: has("Renouveler une alliance", ["ui/confirm"]),
  allianceReject: has("Refuser une alliance", ["ui/tap"]),
  breakAlliance: has("Rompre une alliance", ["state/alliance-over"]),
  peace_offer: has("Proposer la paix", ["state/peace-sent"]),
  peace_reply: has("Répondre à une offre de paix", [
    "state/peace-signed",
    "state/peace-refused",
  ]),
  targetPlayer: has("Désigner une cible à ses alliés", ["order/target"]),
  emoji: has("Envoyer un émoji", ["ui/tap"]),
  quick_chat: has("Envoyer une phrase", ["ui/tap"]),
  embargo: has("Arrêter ou reprendre le commerce", [
    "state/embargo",
    "state/embargo-end",
  ]),
  embargo_all: has("La même chose avec tous", [
    "state/embargo",
    "state/embargo-end",
  ]),
  donate_gold: has("Donner de l'or", ["state/gift-out"]),
  donate_troops: has("Donner des soldats", ["state/gift-out"]),
  toggle_pause: has("Pause, reprise", ["state/pause", "state/resume"]),
  kick_player: has("Expulser un joueur", ["ui/tap"]),
  update_game_config: has("Changer un réglage du salon", ["ui/on", "ui/off"]),
  toggle_game_start_timer: has("Lancer le départ du salon", ["ui/tap"]),
  set_lobby_map: has("Choisir la carte du salon", ["ui/select"]),
  set_lobby_scenario: has("Choisir la situation du salon", ["ui/select"]),
  cheat: has("Panneau de triche", ["ui/tap", "state/gold"]),
  cheat_order: has("Panneau de triche : un ordre", ["ui/tap", "ui/refuse"]),
  crowd_control: none(
    "Effets envoyés par un public en direct",
    "coupé dans SovNation",
  ),
  mark_disconnected: none(
    "Un joueur perd sa connexion",
    "le serveur le note, rien ne se passe à l'écran",
  ),
};

/** What else is heard of a unit than being built and standing there. */
export const LIVES: Readonly<Record<UnitType, Line | null>> = {
  [UnitType.City]: has("grandit, change d'allure", [
    "build/town",
    "build/town-grows",
    "build/stage-2",
    "build/stage-3",
  ]),
  [UnitType.Farm]: null,
  [UnitType.Port]: null,
  [UnitType.Factory]: has("reliée au rail", ["build/station"]),
  [UnitType.Airport]: null,
  [UnitType.DefensePost]: has("ses soldats tiennent le front", [
    "war/front-siege",
  ]),
  [UnitType.SAMLauncher]: has("tire, touche", [
    "war/sam-launch",
    "war/intercept",
    "war/emp-stopped",
  ]),
  [UnitType.MissileSilo]: null,
  [UnitType.CoastalBattery]: has("tire", ["war/battery-shell"]),
  [UnitType.OilWell]: null,
  [UnitType.GasField]: null,
  [UnitType.GoldMine]: null,
  [UnitType.GrainFields]: has("la moisson", ["world/harvest"]),
  [UnitType.UraniumMine]: null,
  [UnitType.Plantation]: null,
  [UnitType.Fishery]: null,
  [UnitType.RareEarthMine]: null,
  [UnitType.LumberCamp]: null,
  [UnitType.MilitaryBridge]: has(
    "s'ouvre, se ferme, on y passe, il est touché, barré ou détruit",
    [
      "bridge/open",
      "bridge/shut",
      "bridge/reopen",
      "bridge/crossed",
      "bridge/struck",
      "bridge/barred",
      "bridge/broken",
    ],
  ),
  [UnitType.Warship]: has(
    "tire, est touché, part en réparation, avertit puis prend un marchand",
    [
      "war/shell",
      "war/shell-hit",
      "war/ship-hit",
      "order/repair",
      "war/warning-shot",
      "war/prize",
    ],
  ),
  [UnitType.AircraftCarrier]: has("lance ses avions, ouvre la glace", [
    "war/catapult",
    "ice/opened",
  ]),
  [UnitType.Submarine]: has("plonge, fait surface, tire", [
    "war/dive",
    "war/surface",
    "war/sea-launch",
  ]),
  [UnitType.TransportShip]: has("débarque, coule", [
    "war/landing",
    "war/beach",
    "war/ship-sinks",
  ]),
  [UnitType.TradeShip]: has("averti, puis pris", [
    "war/warning-shot",
    "war/prize",
  ]),
  [UnitType.Bomber]: has("décolle, largue, tombe", [
    "war/bomber-off",
    "war/bomb-stick",
    "war/bomber-falls",
  ]),
  [UnitType.FighterJet]: has("décolle, se bat, tombe", [
    "war/jet-off",
    "war/gun-burst",
    "war/plane-falls",
  ]),
  [UnitType.TransportPlane]: has("largue ses soldats", [
    "war/paradrop",
    "war/airdrop",
  ]),
  [UnitType.CargoPlane]: has("pris par un chasseur", ["war/prize"]),
  [UnitType.Train]: has(
    "siffle selon la région, fait sonner un passage à niveau",
    [
      "life/whistle-america",
      "life/whistle-europe",
      "life/whistle-asia",
      "life/whistle-steam",
      "life/crossing",
    ],
  ),
  [UnitType.Army]: has("marche", ["order/march-few", "order/march-many"]),
  [UnitType.Shell]: has("part, tombe", ["war/shell", "war/shell-hit"]),
  [UnitType.SAMMissile]: has("part, touche", [
    "war/sam-launch",
    "war/intercept",
  ]),
  [UnitType.AtomBomb]: null,
  [UnitType.HydrogenBomb]: null,
  [UnitType.MIRV]: null,
  [UnitType.MIRVWarhead]: has("tombe, la dernière plus fort", [
    "war/mirv-lance",
    "war/mirv-end",
  ]),
  [UnitType.CruiseMissile]: null,
  [UnitType.EmpMissile]: has("éteint un bâtiment, qui se rallume", [
    "build/off",
    "build/on",
  ]),
};

/** What any building may go through. */
export const FATES: readonly Line[] = [
  has("Le chantier", ["amb/works"], "de près, tant qu'il dure"),
  has("Fini", ["build/done", "build/town"]),
  has("Agrandi", ["build/upgrade", "build/town-grows"]),
  has("Nouvelle allure (niveaux 3 et 6)", ["build/stage-2", "build/stage-3"]),
  has("Éteint, rallumé", ["build/off", "build/on"]),
  has("Pris à quelqu'un, perdu", ["build/captured", "build/lost"]),
  has("Détruit, puis les gravats", ["build/destroyed", "build/rubble"]),
  has("Vendu", ["build/sell"]),
];

export const INFLUENCES: Readonly<Record<InfluenceKind, Line>> = {
  mercenaries: has("Mercenaires", [
    "alert/mercenaries",
    "influence/mercenaries-land",
    "influence/mercenaries-leave",
  ]),
  embargo: has("Embargo", ["influence/embargo-on", "influence/embargo-over"]),
  guerrilla: has("Guérilla", [
    "influence/guerrilla-on",
    "influence/guerrilla",
    "influence/guerrilla-won",
    "influence/guerrilla-lost",
  ]),
  mobilization: has("Mobilisation générale", [
    "influence/mobilization-on",
    "influence/mobilization-over",
  ]),
  bounty: has("Mise à prix", ["influence/bounty-on", "influence/bounty-paid"]),
  cyberattack: has("Cyberattaque", [
    "influence/cyber-on",
    "influence/cyber-over",
  ]),
};

/** What the game says of each tick. */
export const NEWS_OF_A_TICK: Readonly<
  Record<keyof typeof GameUpdateType, Line>
> = {
  Tile: has(
    "Une case change de mains",
    [
      "war/front-advance",
      "war/front-skirmish",
      "war/front-battle",
      "war/front-furnace",
      "war/front-breakthrough",
      "war/front-siege",
    ],
    "le front entier, selon la bataille",
  ),
  Unit: has("Une unité bouge ou change", ["war/shell"], "voir les unités"),
  Player: has("Un pays entre dans les 10, 5, 3 premiers, ou en tête", [
    "state/great-power",
  ]),
  DisplayEvent: has("Un message", ["alert/notice"], "voir les messages"),
  DisplayChatEvent: has("Une phrase d'un joueur", ["state/message"]),
  AllianceRequest: has("On vous demande une alliance", [
    "state/alliance-asked",
  ]),
  AllianceRequestReply: has("Réponse à votre demande", [
    "state/alliance-signed",
    "state/alliance-refused",
  ]),
  BrokeAlliance: has("Un allié vous trahit", ["state/betrayed"]),
  AllianceExpired: has("Une alliance prend fin", [
    "state/alliance-ending",
    "state/alliance-over",
  ]),
  AllianceExtension: has("Une alliance est renouvelée", [
    "state/alliance-signed",
  ]),
  TargetPlayer: has("Un allié désigne une cible", ["order/target"]),
  Emoji: has("On vous envoie un émoji", ["state/emoji"]),
  Win: has("La partie est finie", [
    "state/victory",
    "state/victory-scene",
    "state/defeat",
    "state/defeat-scene",
    "world/fireworks",
    "ui/end",
  ]),
  Hash: none("Contrôle interne du jeu", "rien ne se passe à l'écran"),
  UnitIncoming: has(
    "Un danger arrive sur vous",
    [
      "alert/skirmish",
      "alert/attacked",
      "alert/landing",
      "alert/air-raid",
      "alert/airborne",
      "alert/salvo",
      "alert/nuclear-atom",
      "alert/nuclear-hydrogen",
      "alert/nuclear-mirv",
      "alert/carrier-near",
      "alert/blockade",
      "alert/bridge",
      "alert/mercenaries",
    ],
    "un son par danger",
  ),
  BonusEvent: has("De l'or arrive", ["state/gold"], "si on regarde l'endroit"),
  RailroadConstructionEvent: has("Une ligne de train se pose", [
    "build/station",
  ]),
  RailroadDestructionEvent: has(
    "Une ligne de train disparaît",
    ["build/destroyed"],
    "avec le bâtiment qui la tenait",
  ),
  RailroadSnapEvent: none(
    "Deux lignes se rejoignent",
    "le rail ne change pas à l'écran",
  ),
  ConquestEvent: has("Vous achevez un pays", [
    "state/nation-falls",
    "state/person-falls",
    "state/gold",
  ]),
  EmbargoEvent: has("Le commerce s'arrête ou reprend", [
    "state/embargo",
    "state/embargo-end",
  ]),
  SpawnPhaseEnd: has("La partie commence", ["state/game-start"]),
  GamePaused: has("Pause, reprise", ["state/pause", "state/resume"]),
  DonateEvent: has("Un don reçu, un don envoyé", [
    "state/gift-in",
    "state/gift-out",
  ]),
  NukeLaunchBlocked: has("Une bombe refusée", ["ui/refuse"]),
  WorldEvent: has(
    "Un événement du monde",
    ["world/news", "world/good-news", "world/over"],
    "la dépêche ; l'événement a le sien, voir plus bas",
  ),
  ArmyField: has("Votre armée se déplace", ["order/march-few"]),
  ArmyPull: has("Votre armée est appelée (G)", ["order/march-many"]),
  Peace: has("Offre de paix, signée, refusée, expirée, rompue", [
    "state/peace-asked",
    "state/peace-signed",
    "state/peace-refused",
    "state/peace-expired",
    "state/peace-over",
  ]),
  Wonder: has("Une merveille change de mains", ["wonder/taken", "wonder/lost"]),
  Cheat: has("Panneau de triche", ["state/gold"]),
  Kill: has("Vous détruisez quelque chose", ["build/destroyed"]),
  Losses: none(
    "Le compte des pertes",
    "un chiffre du bilan ; la bataille, elle, s'entend",
  ),
  Influence: has("Une influence commence ou finit", ["influence/bounty-on"]),
  IceBroken: has("La glace se brise", ["ice/shatter", "ice/hole", "ice/step"]),
  IceCrossing: has("Une armée sur la glace, qui cède", ["ice/gives-way"]),
};

/** Every key, by the name the settings give it. */
export const KEYS: Readonly<Record<string, Line>> = {
  toggleView: has("Espace : la carte d'étude", ["ui/study", "ui/study-off"]),
  preventStacking: has("V : ne pas agrandir", ["ui/tick"]),
  coordinateGrid: has("M : grille", ["ui/on", "ui/off"]),
  showStats: has("Maj+D : images par seconde", ["ui/on", "ui/off"]),
  ...Object.fromEntries(
    [
      "buildCity",
      "buildFactory",
      "buildPort",
      "buildDefensePost",
      "buildMissileSilo",
      "buildSamLauncher",
      "buildWarship",
      "buildAtomBomb",
      "buildHydrogenBomb",
      "buildMIRV",
    ].map((k) => [k, has("Prendre une construction en main", ["order/aim"])]),
  ),
  attackRatioDown: has("T : moins de soldats", ["ui/tick"]),
  attackRatioUp: has("Y : plus de soldats", ["ui/tick"]),
  boatAttack: has("B : bateau", ["order/boat"]),
  groundAttack: has("G : l'armée suit le curseur", ["order/march-few"]),
  spreadArmy: has("H : toute l'armée aux frontières", ["order/rally"]),
  operations: has("Z : opérations", ["ui/open", "ui/close"]),
  retaliateAttack: has("Riposter", ["order/attack"]),
  requestAlliance: has("K : alliance", ["ui/confirm"]),
  breakAlliance: has("L : rompre", ["state/alliance-over"]),
  targetPlayer: has("N : cible", ["order/target"]),
  donateTroops: has("J : donner des soldats", ["state/gift-out"]),
  donateGold: has("O : donner de l'or", ["state/gift-out"]),
  emojiMenu: has("F : émojis", ["ui/open"]),
  quickChat: has("R : phrases", ["ui/open"]),
  playerPanel: has("I : fiche du pays", ["ui/open"]),
  swapDirection: has("U : sens de la bombe", ["ui/tick"]),
  ...Object.fromEntries(
    ["zoomOut", "zoomIn", "zoomOutMinus", "zoomOutNumpad", "zoomInEqual"]
      .concat("zoomInNumpad")
      .map((k) => [
        k,
        has(
          "Approcher, éloigner",
          ["amb/sky", "amb/space", "globe/rise", "globe/dive", "globe/notch"],
          "le monde change de son avec la hauteur, puis le globe",
        ),
      ]),
  ),
  centerCamera: has("C : retour à mon pays", ["ui/glide"]),
  ...Object.fromEntries(
    ["moveUp", "moveLeft", "moveDown", "moveRight"]
      .flatMap((k) => [k, `${k}Arrow`])
      .map((k) => [
        k,
        has(
          "Se déplacer sur la carte",
          ["amb/land", "amb/sea"],
          "les paysages passent l'un dans l'autre",
        ),
      ]),
  ),
  boxSelectWarships: has("Encadrer ses navires", ["ui/grab", "ui/drop"]),
  selectAllWarships: has("X : tous ses navires", ["ui/select"]),
  resetGfx: has("Redessiner la carte", ["ui/tap"]),
  pauseGame: has("P : pause", ["state/pause", "state/resume"]),
  gameSpeedUp: has("Plus vite", ["ui/tick"]),
  gameSpeedDown: has("Moins vite", ["ui/tick"]),
  ...Object.fromEntries(
    [
      "buildMenuModifier",
      "buildScrollModifier",
      "emojiMenuModifier",
      "shiftKey",
      "altKey",
    ].map((k) => [
      k,
      none("Touche tenue avec une autre", "c'est l'autre qui s'entend"),
    ]),
  ),
};

/** Messages that need no sound of their own: what they tell has one. */
export const MESSAGES: Readonly<Record<string, Line>> = {
  assault_incoming: has("", ["alert/airborne"]),
  airlift_incoming: has("", ["alert/airborne"]),
  assault_away: has("", ["order/op-assault"]),
  bridge_toward_you: has("", ["alert/bridge"]),
  salvo_incoming: has("", ["alert/salvo"]),
  enemy_carrier_near: has("", ["alert/carrier-near"]),
  mercenaries_on_you: has("", ["alert/mercenaries"]),
  bombers_incoming: has("", ["alert/air-raid"]),
  landing_incoming: has("", ["alert/landing"]),
  naval_invasion_inbound: has("", ["alert/landing"]),
  atom_bomb_inbound: has("", ["alert/nuclear-atom"]),
  atom_bomb_inbound_count: has("", ["alert/nuclear-atom"]),
  hydrogen_bomb_inbound: has("", ["alert/nuclear-hydrogen"]),
  hydrogen_bomb_inbound_count: has("", ["alert/nuclear-hydrogen"]),
  mirv_inbound_alarm: has("", ["alert/nuclear-mirv"]),
  mirv_inbound_alarm_count: has("", ["alert/nuclear-mirv"]),
  attack_incoming: has("", ["alert/attacked"]),
  under_attack: has("", ["alert/attacked"]),
  attack_outgoing: has("", ["order/attack"]),
  // The order has just been heard: a word on where its men are, no more.
  attack_troops_marching: has("", ["order/attack"]),
  attack_reinforcements_coming: has("", ["order/attack"]),
  attack_cancelled_retreat: has("", ["order/retreat"]),
  retreating: has("", ["order/retreat"]),
  port_blockaded: has("", ["alert/blockade"]),
  atom_bomb_detonated: has("", ["war/atom-hit"]),
  hydrogen_bomb_detonated: has("", ["war/hydrogen-hit"]),
  emp_missile_landed: has("", ["war/emp-hit"]),
  missile_intercepted: has("", ["war/intercept"]),
  boat_shelled: has("", ["war/ship-hit"]),
  ice_gave_way: has("", ["ice/gives-way"]),
  bounty_on_you: has("", ["influence/bounty-on"]),
  bounty_posted: has("", ["influence/bounty-on"]),
  cyberattack_on_you: has("", ["influence/cyber-on"]),
  cyberattack_over: has("", ["influence/cyber-over"]),
  embargo_on_you: has("", ["influence/embargo-on"]),
  embargo_on_you_oil: has("", ["influence/embargo-on"]),
  embargo_over: has("", ["influence/embargo-over"]),
  guerrilla_on_you: has("", ["influence/guerrilla-on"]),
  guerrilla_won: has("", ["influence/guerrilla-won"]),
  guerrilla_broken: has("", ["influence/guerrilla-lost"]),
  mercenaries_done: has("", ["influence/mercenaries-leave"]),
  mercenaries_left: has("", ["influence/mercenaries-leave"]),
  mobilization_over: has("", ["influence/mobilization-over"]),
  conquered_no_gold: has("", ["state/nation-falls"]),
  received_gold_from_conquest: has("", ["state/nation-falls"]),
  received_gold_from_captured_plane: has("", ["war/prize"]),
  received_gold_from_captured_ship: has("", ["war/prize"]),
  trade_ships_captured: has("", ["alert/bad-news"]),
  received_gold_from_player: has("", ["state/gift-in"]),
  received_troops_from_player: has("", ["state/gift-in"]),
  sent_gold_to_player: has("", ["state/gift-out"]),
  sent_troops_to_player: has("", ["state/gift-out"]),
  sent_emoji: has("", ["state/emoji"]),
  sent_emoji_all: has("", ["state/emoji"]),
  unit_voluntarily_deleted: has("", ["build/sell"]),
  building_taken: has("", ["build/captured"]),
  buildings_taken: has("", ["build/captured"]),
  building_lost: has("", ["build/lost"]),
  buildings_lost: has("", ["build/lost"]),
  request_alliance: has("", ["state/alliance-asked"]),
  renew_alliance: has("", ["state/alliance-asked"]),
  about_to_expire: has("", ["state/alliance-ending"]),
  alliance_accepted: has("", ["state/alliance-signed"]),
  alliance_rejected: has("", ["state/alliance-refused"]),
  alliance_request_status: has("", ["state/alliance-signed"]),
  alliance_request_sent: has("", ["ui/confirm"]),
  alliance_expired: has("", ["state/alliance-over"]),
  betrayed_you: has("", ["state/betrayed"]),
  betrayal_description: has("", ["state/alliance-over"]),
  attack_request: has("", ["order/target"]),
  peace_offer: has("", ["state/peace-sent"]),
  peace_request: has("", ["state/peace-asked"]),
  peace_request_because: has("", ["state/peace-asked"]),
  peace_signed: has("", ["state/peace-signed"]),
  peace_refused: has("", ["state/peace-refused"]),
  peace_refused_because: has("", ["state/peace-refused"]),
  peace_expired: has("", ["state/peace-expired"]),
  peace_over: has("", ["state/peace-over"]),
  peace_faded: has("", ["alert/notice"]),
  battle_named: has("", ["state/battle-named"]),
  battle_over: has("", ["state/battle-remembered"]),
  battle_over_at_sea: has("", ["state/battle-remembered"]),
  ship_named: has("", ["state/ship-named"]),
  ship_sunk: has("", ["state/ship-famous-lost"]),
  ship_lost: has("", ["state/ship-famous-lost"]),
  wonder_won: has("", ["wonder/taken"]),
  wonder_won_more: has("", ["wonder/taken"]),
  wonder_lost: has("", ["wonder/lost"]),
  wonder_lost_to: has("", ["wonder/lost"]),
  wonder_pays: has("", ["wonder/eiffel"]),
  bomb_report_none: has("", ["alert/notice"]),
  salvo_report_none: has("", ["alert/notice"]),
  bomb_suffered_none: has("", ["alert/bad-news"]),
  salvo_suffered_none: has("", ["alert/bad-news"]),
};

/** Orders turned down after all: the desk says no. */
export const TURNED_DOWN: readonly string[] = [
  "army_no_border",
  "army_unreachable",
  "assault_no_base",
  "assault_under_way",
  "attack_no_troops_here",
  "boat_no_troops_free",
  "fleet_no_passage",
  "fleet_no_ships",
  "fleet_not_at_war",
  "grounded_bombers",
  "grounded_fleet",
  "grounded_planes",
  "landing_no_carrier",
  "landing_no_coast",
  "landing_under_way",
  "needs_carrier",
  "no_boats_available",
  "no_bomber_ready",
  "salvo_no_gold",
  "salvo_no_submarine",
  "ships_no_way",
];

/** Words of a card or of its buttons, not news. */
export const WORDS: readonly string[] = [
  "accept_alliance",
  "accept_peace",
  "alliance_unanswered",
  "reject_alliance",
  "reject_peace",
  "betrayal_debuff_ends",
  "duration_second",
  "duration_seconds_plural",
  "focus",
  "ignore",
  "log_label",
  "other_players_count",
  "see_where",
  "time_to_answer",
];

/** What comes by itself, or with the hour, the sky and the year. */
export const WORLD_ROUND: readonly Line[] = [
  has("Le compte à rebours du départ", ["state/count"], "entre amis"),
  has(
    "Les dix dernières secondes d'une partie minutée",
    ["state/count"],
    "une par seconde",
  ),
  has("La fin de la trêve", ["state/truce-over"]),
  has("Le printemps", ["world/spring", "life/yard"]),
  has("L'été", ["world/summer"]),
  has("L'automne", ["world/autumn"]),
  has("L'hiver", ["world/winter"]),
  has("La pluie", ["amb/rain"]),
  has("La tempête", ["amb/storm"]),
  has("La neige", ["amb/snow"]),
  has("L'éclair", ["world/thunder"]),
  has("L'aurore boréale", ["amb/aurora"]),
  has("La mousson, sa fin, ses eaux", [
    "world/monsoon",
    "world/monsoon-ends",
    "amb/flood",
  ]),
  has("La mer gèle ou dégèle, un navire est pris", [
    "ice/caught",
    "ice/freed",
    "ice/joins",
    "ice/thaw",
  ]),
  has("Le nuage de sauterelles, tant qu'il reste", ["amb/locusts"]),
  has("Le sol qui brûle après une bombe", ["war/burning"]),
  has("Le choc entre deux armées", ["order/clash"]),
  has("Une bataille reçoit son nom, on s'en souvient", [
    "state/battle-named",
    "state/battle-remembered",
  ]),
  has("Un navire devient célèbre, gagne, coule", [
    "state/ship-named",
    "state/ship-mark",
    "state/ship-famous-lost",
  ]),
  has("La une du journal", ["state/front-page"]),
];

/** The open country by day, and once it is dark. */
export const COUNTRIES: readonly Line[] = [
  has("Le monde vu de haut", ["amb/sky"]),
  has("Le globe", ["amb/space"]),
  has("La campagne", ["amb/land", "amb/night"], "le jour, la nuit"),
  has("Le sud", ["amb/south", "amb/night-south"], "le jour, la nuit"),
  has("La savane", ["amb/savanna", "amb/night-savanna"], "le jour, la nuit"),
  has("La jungle", ["amb/jungle", "amb/night-jungle"], "le jour, la nuit"),
  has("Le désert", ["amb/desert", "amb/night-desert"], "le jour, la nuit"),
  has("Le froid", ["amb/cold", "amb/night-cold"], "le jour, la nuit"),
  has("La mer", ["amb/sea", "amb/night-sea"], "le jour, la nuit"),
  has("Une ville", ["amb/city", "amb/night-city"], "le jour, la nuit"),
  has("Un village", ["amb/village", "life/yard"]),
  has("Un bois", ["amb/woods"]),
  has("Une rivière", ["amb/river"]),
  has("Un récif", ["amb/reef"]),
  has("Une tranchée d'hier, des ruines", ["life/crow"]),
  has("La pierre d'une bataille", ["life/memorial"]),
  has("Une épave", ["life/wreck"]),
];

const press: Sound[] = ["ui/hover", "ui/tap"];
const opens: Sound[] = ["ui/hover", "ui/open", "ui/close"];
const choice: Sound[] = ["ui/hover", "ui/select"];
const switches: Sound[] = ["ui/hover", "ui/on", "ui/off"];
const slider: Sound[] = ["ui/tick"];
const travels: Sound[] = ["ui/hover", "ui/glide"];
const read = "se lit seulement ; ce qui la change s'entend";

/** The interface, by place. */
export const SCREEN: Readonly<Record<string, readonly Line[]>> = {
  "Barre du haut": [
    none("Carte de la nation : drapeau, rang, soldats, or", read),
    has("Objectif, et son panneau", opens),
    has("Horloge et mois", ["world/spring", "state/count"]),
    has("Vitesse, et ×0.5 ×1 ×2 Max", [...opens, "ui/tick"]),
    has("Pause, reprendre", ["state/pause", "state/resume"]),
    has("Nouveau salon", press),
    has("Réglages, menu", opens),
    has("Partager le lien", [...press, "ui/note"]),
    has("Plein écran", press),
    has("Bilan", opens),
    has("Quitter, et sa confirmation", [...opens, "ui/confirm"]),
    has("Compte à rebours du départ", ["state/count"]),
    has("Trêve de départ", ["state/truce-over"]),
  ],
  "Menu de la partie": [
    has("Sauvegarder", [...press, "ui/note", "ui/refuse"]),
    has("Graphiques, Paramètres", opens),
    has("Terrain", switches),
    has("Modificateurs", press),
  ],
  "Barre du bas": [
    has("Part de soldats envoyée", slider),
    none("Conseil au-dessus de la barre", read),
    none("Barre de soldats et d'or", read),
    has("Trouver mon pays", travels),
    has("Déplacer l'armée", ["order/aim", "order/march-few"]),
    has("Retour aux frontières", ["order/rally"]),
    has("Opérations, son tableau", opens),
    has("Un ordre du tableau", ["order/aim", "ui/refuse"]),
    has("Acheter, sur une ligne", press),
    has("Un ordre en main, l'annuler", ["order/aim", "ui/close"]),
    has("Salve ou bombardement, nombre de bombes, sommes", choice),
    has("Lancer une influence", ["order/influence"]),
    has("Arrêter un contrat de mercenaires", ["order/retreat"]),
    has("Débarquement en cours", travels),
    has("Jauge de l'armée (G)", ["order/march-few", "order/march-many"]),
    has("Bannière des frontières (H)", ["order/rally"]),
  ],
  "Colonne de droite": [
    has("Classement, Fronts (déplier)", opens),
    has("Onglets Terres, Mises à prix", choice),
    has("Un pays du classement, un front, une attaque", travels),
    has("Mettre à prix", ["order/aim"]),
    has("Riposter", ["order/attack"]),
    has("Annuler une attaque", ["order/retreat"]),
    has("Pastilles Latence, Connexion, Performances", press),
  ],
  "Barre de construction": [
    has("Une catégorie, sa liste", opens),
    has("Faire défiler la liste, « encore N plus bas »", [
      "ui/scroll",
      "ui/tap",
    ]),
    has("Un bâtiment, un navire, une bombe", ["order/aim", "ui/refuse"]),
    has("Une influence", ["order/aim", "ui/refuse"]),
    has("La bulle d'une ligne", ["ui/hover"]),
    has("Quantités ×1 ×2 ×5 ×10 Max", choice),
    has("Poser sur la carte", ["build/city", "ui/refuse"]),
    has("Annuler (Échap, clic droit)", ["ui/close"]),
    has("Message de refus, son bouton", ["ui/refuse", "ui/tap"]),
    has("L'or dépensé", ["build/city"], "avec ce qu'on achète"),
    none(
      "Portées, ombre du bâtiment sous le curseur",
      "elles suivent la souris sans arrêt",
    ),
  ],
  "Roue du clic droit": [
    has("S'ouvrir, se fermer", ["ui/wheel-open", "ui/wheel-close"]),
    has("Ses choix qui arrivent", [
      "ui/wheel-few",
      "ui/wheel-some",
      "ui/wheel-many",
    ]),
    has("Passer sur un choix, le prendre", ["ui/wheel-hover", "ui/wheel-pick"]),
    has("Un choix impossible", ["ui/wheel-blocked"]),
  ],
  "Messages et cartes": [
    has("Une nouvelle", ["alert/notice", "alert/bad-news"], "voir messages"),
    has("Une nouvelle, « voir » : y aller", travels),
    has("Alliance, paix, renouvellement : ses boutons", [
      ...press,
      "ui/confirm",
    ]),
    has("Message court", ["ui/note", "ui/refuse"], "vert ou bleu, rouge"),
    has("Cadre d'alerte au bord de l'écran", ["alert/attacked"]),
    has("Guide : une étape réussie", ["ui/done"]),
    has("Guide : Passer, Compris, Aller, fermer", [...press, "ui/glide"]),
    has("« Où commencer ? »", [...choice, "ui/glide"]),
    has("Tchat", [...opens, "state/message"]),
    none("Emplacement de publicité", "vide dans SovNation"),
  ],
  "Fiche d'un pays": [
    has("L'ouvrir, la fermer", opens),
    has("Tchat, Émojis, Signaler, Modération", opens),
    has("Cibler", ["order/target"]),
    has("Donner des soldats, de l'or", [...opens, "state/gift-out"]),
    has("Curseur d'un don, 10 % à Max", ["ui/tick", "ui/select"]),
    has("Commerce", ["state/embargo", "state/embargo-end"]),
    has("Alliance, la rompre", ["ui/confirm", "state/alliance-over"]),
    has("Une phrase, un émoji, un favori", choice),
    none("Ses alliances, trahisons, prime", read),
    none("Carte sous le curseur", "elle suit la souris sans arrêt"),
  ],
  "Écran de fin": [
    has("Il s'ouvre", ["ui/end", "state/victory", "state/defeat"]),
    has("La grande scène", ["state/victory-scene", "state/defeat-scene"]),
    has("Le journal", ["state/front-page"]),
    has("Continuer, Rejouer, Partager, Quitter", press),
  ],
  Accueil: [
    has("Écrire son nom, chercher un pays", ["ui/key"]),
    has("Un pays de la liste, une couleur", choice),
    has("Faire défiler", ["ui/scroll"]),
    has("Jouer en solo, Créer, Rejoindre, Reprendre", opens),
    has("Apprendre en jouant, Tester mon PC", press),
    has("Style, langue, aide", [...opens, "ui/select"]),
    has("Liens du bas", press),
    has("Sauvegardes : reprendre, renommer, supprimer", [
      ...press,
      "ui/key",
      "ui/confirm",
    ]),
    has("Carte, difficulté", choice),
    has("Tribus, Nations", slider),
    has("Premières leçons : réussi, pas encore permis", [
      "ui/done",
      "ui/refuse",
    ]),
    has("« Tester mon PC » : le résultat", ["ui/done", "ui/confirm"]),
    has("Options à cocher", switches),
    has("Commencer la partie", ["ui/confirm"]),
  ],
  Paramètres: [
    has("Onglets, listes", choice),
    has("Interrupteurs", switches),
    has("Curseurs, volumes", slider, "un volume s'entend pendant le réglage"),
    has("Une nouvelle touche, la remettre", [
      ...press,
      "ui/confirm",
      "ui/refuse",
    ]),
    has("Réglages avancés, à déplier", opens),
    has("Tester un son", ["ui/tap", "alert/attacked"]),
    has("Copier, appliquer, rétablir", [...press, "ui/note"]),
  ],
  Partout: [
    has("Tout bouton, survolé puis pressé", press),
    has("Tout champ où l'on écrit", ["ui/key"]),
    has("Toute liste qu'on fait défiler", ["ui/scroll"]),
    has("Toute fenêtre", ["ui/open", "ui/close"]),
    has("Une question avant d'agir, sa réponse", [...opens, "ui/confirm"]),
    has("« Partie ouverte ailleurs »", ["ui/note"]),
    has("Toute validation", ["ui/confirm"]),
    has("Tout refus", ["ui/refuse"]),
  ],
};
