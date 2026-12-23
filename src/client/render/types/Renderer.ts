import type { FleetMissionStatus } from "@sovnation/engine-api/game/Fleets";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import type {
  Diplomacy,
  LandingStatus,
} from "@sovnation/engine-api/game/GameTypes";
import type {
  InfluenceKind,
  PlayerInfluence,
} from "@sovnation/engine-api/game/Influences";

/** TrainType enum — numeric values matching UnitState.trainType. */
export enum TrainType {
  Engine = 0,
  TailEngine = 1,
  Carriage = 2,
}

/** Numeric player type — matching PlayerStatic.playerType. */
export enum PlayerTypeEnum {
  Human = 0,
  Bot = 1,
  Nation = 2,
}

/** Static player data from the header dictionary */
export interface PlayerStatic {
  smallID: number;
  id: string;
  name: string;
  displayName: string;
  clanTag: string | null;
  clientID: string | null;
  playerType: PlayerTypeEnum;
  team: string | null;
  isLobbyCreator: boolean;
  /** Resolved flag image URL, or undefined for no flag. */
  flag?: string;
  /** Resolved crown-cosmetic image URL, or undefined for no crown. */
  crown?: string;
  /** Plays under the verified account username — blue check next to the name. */
  verified?: boolean;
  /** Hex color (e.g. "#ff0000"). Populated from territoryColor (live) or palette (replay). */
  color?: string;
}

export interface AttackData {
  attackerID: number;
  targetID: number;
  troops: number;
  id: string;
  retreating: boolean;
}

export interface AllianceData {
  id: number;
  other: string;
  createdAt: number;
  expiresAt: number;
  hasExtensionRequest: boolean;
}

export interface EmojiData {
  message: string;
  senderID: number;
  recipientID: number | "AllPlayers";
  createdAt: number;
}

export interface PlayerState {
  smallID: number;
  isAlive: boolean;
  isDisconnected: boolean;
  killedBy: string | null;
  deathPosition: number | null;
  tilesOwned: number;
  gold: number;
  /** Cumulative ship-trade revenue (live, from PlayerUpdate). */
  tradeGold: number;
  /** Cumulative train revenue: own trains + external stops (live). */
  trainGold: number;
  /** Cumulative piracy revenue: captured-ship payouts (live). */
  piracyGold: number;
  /** Cumulative gold received from all sources (live). */
  goldEarned: number;
  troops: number;
  isTraitor: boolean;
  traitorRemainingTicks: number;
  inDoomsdayClock: boolean;
  isDecaying: boolean;
  markedDoomsdayClockTick: number;
  betrayals: number;
  /** Continents a person has land on, one bit each (undefined for others). */
  continents?: number;
  /** The landing a person has under way, if any. */
  landing: LandingStatus | null;
  /** SovNation: a person's missions at sea, if any. */
  fleet?: FleetMissionStatus[] | null;
  /** A person's wars, peaces and offers of peace (null for others). */
  diplomacy: Diplomacy | null;
  /** What Influence does to it (null: nothing). */
  influence: PlayerInfluence | null;
  hasSpawned: boolean;
  /** TileRef the player picked as their spawn (undefined if not yet spawned). */
  spawnTile?: number;
  lastDeleteUnitTick: number;
  allies: number[];
  embargoes: number[];
  targets: number[];
  outgoingAttacks: AttackData[];
  incomingAttacks: AttackData[];
  outgoingAllianceRequests: string[];
  alliances: AllianceData[];
  outgoingEmojis: EmojiData[];
}

export interface UnitState {
  id: number;
  unitType: string;
  ownerID: number;
  lastOwnerID: number | null;
  pos: number;
  lastPos: number;
  isActive: boolean;
  reachedTarget: boolean;
  retreating: boolean;
  targetable: boolean;
  waitTicks: number;
  markedForDeletion: number | false; // -1 -> false, else tick
  health: number | null;
  underConstruction: boolean;
  /** SovNation: tick range of a captured structure's conversion, or null. */
  conversionStart?: number | null;
  conversionEnd?: number | null;
  /** SovNation: tick range an EMP missile switches a structure off, or null. */
  disabledStart?: number | null;
  disabledEnd?: number | null;
  /** SovNation: small id of whoever's submarines hold it out of service. */
  disabledBy?: number | null;
  targetUnitId: number | null;
  targetTile: number | null;
  troops: number;
  missileTimerQueue: number[];
  level: number;
  veterancy: number;
  hasTrainStation: boolean;
  trainType: number | null; // 0=Engine, 1=TailEngine, 2=Carriage
  loaded: boolean | null;
  constructionStartTick: number | null;
  samUpgradeStartTick: number | null;
  samUpgradeStartRange: number | null;
  samUpgradeTargetLevel: number | null;
  samUpgradeDuration: number | null;
  /** SovNation: where the game has the hull of a ship of a fleet. */
  hull?: { x: number; y: number; heading: number };
}

/** Minimal dead-unit data needed by the FX pass. */
export interface DeadUnitFx {
  /** Where known: it goes down where it was drawn. */
  unitID?: number;
  unitType: string;
  pos: number;
  reachedTarget: boolean;
  /** Firing player's smallID — resolves their nuke-explosion cosmetic. */
  ownerSmallID: number;
  /**
   * Resolved nuke-explosion render params (the firing player's cosmetic).
   * Attached by WebGLFrameBuilder before the FX pass consumes the event;
   * undefined when the owner has no nuke-explosion cosmetic (default FX).
   */
  explosion?: NukeExplosionRenderParams;
  /** Ticks since the event occurred (0 = this frame, >0 = seeked past it). */
  tickAge?: number;
  /** A ship or a plane brought down, not one that simply arrived. */
  fell?: boolean;
  /** Way it was going, radians, and whether there is land under it. */
  heading?: number;
  overLand?: boolean;
}

/** A country that has just lost its last tile. */
export interface EliminationFx {
  smallID: number;
  x: number;
  y: number;
  /** Size of its name on the map, in tiles: how big it still looked. */
  size: number;
}

/** The end of the game: in whose colours the fireworks are. */
export interface VictoryFx {
  smallID: number;
}

/**
 * Max palette colors a shockwave instance can carry (vertex-attribute budget);
 * a longer cosmetic palette is truncated.
 */
export const MAX_NUKE_EXPLOSION_COLORS = 4;

/**
 * A firing player's nuke-explosion cosmetic, resolved from catalog attributes
 * into renderer-ready values. `type` picks the visual — an expanding
 * "shockwave" ring, or a firework burst of twinkling "sparkles" that ride
 * outward from the center with the expanding front.
 * `colors` is the palette the effect cycles through
 * (1..MAX_NUKE_EXPLOSION_COLORS rgb in 0..1, never empty);
 * maxRadius is the effect's final radius in world tiles when it fades out
 * (absolute — it does NOT scale with the bomb's blast radius); speed is the
 * rate the effect's width grows in world tiles/s (the effect lasts
 * 2·maxRadius / speed seconds); thickness is the ring band's thickness — or
 * the average sparkle size, glints hash-vary ±50% around it — in world tiles
 * (constant while the effect expands);
 * transitionSpeed is the palette step rate in colors/s (0 = static, negative
 * = reverse cycle) — same semantics as the trail shader's transition
 * frequency (sparkles hash a per-sparkle palette offset on top).
 * Sparkles additionally carry density — roughly the total number of glints
 * in the burst (the renderer derives its grid pitch from it, clamped sane).
 */
interface NukeExplosionRenderParamsBase {
  colors: readonly (readonly [number, number, number])[];
  maxRadius: number;
  speed: number;
  thickness?: number;
  transitionSpeed: number;
}

export type NukeExplosionRenderParams =
  | (NukeExplosionRenderParamsBase & { type: "shockwave" })
  | (NukeExplosionRenderParamsBase & { type: "sparkles"; density?: number })
  | (NukeExplosionRenderParamsBase & { type: "embers"; density?: number });

/** Default nuke-explosion color (purple) when a cosmetic has no usable color. */
export const DEFAULT_NUKE_EXPLOSION_COLOR: readonly [number, number, number] = [
  0.6, 0.1, 1,
];

/** Conquest event data for the gold popup + sword sprite FX. */
export interface ConquestFx {
  x: number; // world tile X (conquered player's name location)
  y: number; // world tile Y
  gold: number; // gold amount awarded
  /** Ticks since the event occurred (0 = this frame, >0 = seeked past it). */
  tickAge?: number;
}

export interface NameEntry {
  playerID: string;
  x: number;
  y: number;
  size: number;
}

/** Per-player status data for the GPU name/status-icon passes. */
export interface PlayerStatusData {
  crown: boolean;
  traitor: boolean;
  disconnected: boolean;
  alliance: boolean;
  allianceReq: boolean;
  target: boolean;
  embargo: boolean;
  nukeActive: boolean;
  nukeTargetsMe: boolean;
  inDoomsdayClock: boolean;
  doomsdayClockDraining: boolean;
  doomsdayClockDecaying: boolean;
  doomsdayClockWarnProgress: number;
  traitorRemainingTicks: number;
  allianceFraction: number;
  allianceRemainingTicks: number;
}

/** Ghost structure preview data for build-mode visualization. */
/**
 * The land where a SovNation resource site may stand, lit while the player
 * hovers or places it (RegionHighlightPass): one byte per tile of the box
 * [x0, x0 + w) × [y0, y0 + h). 0: not there; 1: open; 2: open, and the
 * player already has sites in that region; 3: the region is full.
 */
export interface RegionMask {
  x0: number;
  y0: number;
  w: number;
  h: number;
  data: Uint8Array;
}

/** SovNation: a military bridge a click would build, from bank to bank. */
export interface BridgePlan {
  x: number;
  y: number;
  dx: number;
  dy: number;
  allowed: boolean;
}

/** A SovNation coastal battery as the map draws it (CoastalWallPass). */
export interface CoastalBatteryVisual {
  id: number;
  /** Centre, in tiles. */
  x: number;
  y: number;
  /** Zone radius, in tiles. */
  radius: number;
  /** Owner's small id. */
  owner: number;
  /** Owner's tone, 0..1 RGB. */
  color: [number, number, number];
}

/** A SovNation world event as the map draws it (see WorldEventPass). */
export interface WorldEventVisual {
  id: number;
  /** WorldEventKind. */
  kind: number;
  /** Centre, in tiles. */
  x: number;
  y: number;
  /** In tiles; 0 draws nothing. */
  radius: number;
  /** performance.now() of each phase, null until it happens. */
  warnedAt: number;
  struckAt: number | null;
  endedAt: number | null;
}

export type { InfluenceKind };

/**
 * A SovNation influence under way, as the map draws it (InfluencePass,
 * effects/InfluenceEffects.ts). Never who pays for it, unless it is the
 * player: the map must not tell. Ticks are the game's.
 */
export interface InfluenceVisual {
  id: number;
  kind: InfluenceKind;
  /** Small id of the country it is done to (guerrilla: of the invader). */
  target: number;
  startTick: number;
  /** When it is due to end... */
  endTick: number;
  /** ...and when it did, null as long as it lasts. */
  endedTick: number | null;
  /** It ended because somebody stopped it. */
  broken: boolean;
  /** Where: the capital a cyberattack starts from, the mercenaries' landing. */
  tile: number | null;
  /** The land a guerrilla is after; sent once. */
  tiles: readonly number[] | null;
  /**
   * Guerrilla: small id of the country that gets its land back. Mercenaries:
   * of their own grey army. 0 otherwise.
   */
  other: number;
  /**
   * 0..1. Guerrilla: how close the land is to being free. Embargo: 0 when an
   * oil well keeps the fleet and the planes going.
   */
  progress: number;
  /** What is left of a bounty. */
  pot: number;
  /** The player at this screen pays for it. */
  yours: boolean;
}

/** The stone of a named battle (Memorials.ts), on the tile it stands on. */
export interface MemorialVisual {
  x: number;
  y: number;
  /** Set down just now: it rises. Those of a save were always there. */
  fresh: boolean;
}

/** The ship the player asks about, with what it sank (HullMarksPass). */
export interface FamousShip {
  unit: number;
  unitType: string;
  /** Ships of war, and troop ships. */
  sunk: number;
  boats: number;
  /** As the map writes it; null for one that has none yet. */
  name: string | null;
  mine: boolean;
}

/** A wonder of the world as the map draws it (Landmarks.ts, WonderPass). */
export interface WonderVisual {
  /** Number in WONDERS (engine-lib/game/Wonders.ts). */
  wonder: number;
  /** The tile that decides who has it. */
  x: number;
  y: number;
  /** Small id of who has it, 0 nobody. */
  owner: number;
  /** Tick they took it. */
  since: number;
  /** It pays them. */
  held: boolean;
  /**
   * performance.now() when it last changed hands and when it began to pay,
   * 0 for what was so when the game was opened.
   */
  takenAt: number;
  heldAt: number;
}

export interface GhostPreviewData {
  snapToPlacement?: boolean; // Keep displaced structure previews at the resolved build tile.
  ghostType: string; // UnitType string ("City", "Port", etc.)
  tileX: number; // Hover tile X
  tileY: number; // Hover tile Y
  radiusTileX: number;
  radiusTileY: number;
  canBuild: boolean; // Valid placement?
  canUpgrade: boolean; // Upgrading existing structure?
  /** The new name of the building enlarged; none when it keeps its own. */
  becomes?: string;
  cost: number; // Gold cost
  multiplier?: number; // Upgrade multiplier (e.g., 5 for x5)
  /** Whether to render the cost label under the ghost (user setting). */
  showCost: boolean;
  /** True if the player has enough gold to afford this build (drives label color). */
  canAfford: boolean;
  ghostRailPaths: TileRef[][]; // TileRef paths for City/Port/Factory previews
  overlappingRailroads: TileRef[]; // TileRefs containing rails in snap zone
  ownerID: number; // Player's smallID (for color)
  /** Tile position of existing structure being upgraded (null if fresh build). */
  upgradeTargetTile: number | null;
  /** Range radius in tiles for the placement circle (0 = no circle). */
  rangeRadius: number;
  /** What nuking here would do to your alliances (colors the range circle). */
  rangeWarning: RangeWarning;
}

/**
 * Range circle warning for a nuke preview: "breaksAlliance" (yellow)
 * breaks an alliance with a traitor or disconnected ally, which carries no
 * traitor mark; "traitor" (flashing red) betrays an ally and marks you a
 * traitor; "ownLand" (flashing red too) reaches my own land.
 */
export type RangeWarning = "none" | "breaksAlliance" | "traitor" | "ownLand";

/** Nuke trajectory preview data — Bezier control points + color thresholds. */
export interface NukeTrajectoryData {
  /** Bezier control points (world-space tile coordinates). */
  p0x: number;
  p0y: number;
  p1x: number;
  p1y: number;
  p2x: number;
  p2y: number;
  p3x: number;
  p3y: number;
  /** t-value (0..1) where bomb leaves source's targetable range. -1 if ranges overlap. */
  tUntargetableStart: number;
  /** t-value (0..1) where bomb enters target's targetable range. -1 if ranges overlap. */
  tUntargetableEnd: number;
  /** t-value (0..1) of first SAM intercept point. 1.0 = no intercept. */
  tSamIntercept: number;
}

/**
 * A rectangular region of terrain texels to re-upload, with its bytes stored
 * row-major in a shared buffer (rects are concatenated in array order).
 * Water-nuke deltas use one-row rects (h = 1); a full re-upload (context
 * restore) is a single map-sized rect.
 */
export interface TerrainRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Input data for attack ring visualization. */
export interface AttackRingInput {
  x: number;
  y: number;
  unitId: number;
}

/** In-flight nuke target circle data. */
export interface NukeTelegraphData {
  x: number;
  y: number;
  innerRadius: number;
  outerRadius: number;
  /** Launcher vs local player: 0 = self, 1 = ally/teammate, 2 = enemy. */
  relation: number;
}

/** Lean config for constructing the GPU renderer — no replay-specific fields. */
export interface RendererConfig {
  mapWidth: number;
  mapHeight: number;
  unitTypes: string[];
  players: PlayerStatic[];
  /**
   * Pre-allocated player capacity for GPU textures.
   * Defaults to `players.length` when omitted. Set higher when players
   * arrive after construction (e.g. bots are created on tick 1).
   */
  maxPlayers?: number;
}
