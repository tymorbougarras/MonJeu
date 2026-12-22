import { GameMap, TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  NationMood,
  NationTemperament,
  PlayerProfile,
  PlayerType,
  Relation,
  Structures,
  TerrainType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AllianceView } from "@sovnation/engine-api/game/GameUpdates";
import { UnitLike } from "@sovnation/engine-api/game/ReadViews";
import { isPermanentAlliance } from "@sovnation/engine-lib/configuration/Config";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { GROUND_RULES } from "@sovnation/engine-lib/game/Climate";
import { Ground, ticksUntilChange } from "@sovnation/engine-lib/game/Seasons";
import { assetUrl } from "@sovnation/shared/AssetUrls";
import {
  EventBus,
  type EventConstructor,
  type GameEvent,
} from "@sovnation/shared/EventBus";
import { html, LitElement, TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { keyed } from "lit/directives/keyed.js";
import { CardCatalogueRequest } from "../../components/card/CardCatalogueRequest";
import {
  loadedCardBackgroundUrl,
  stillBackdropLayers,
} from "../../components/card/StillCardBackdrop";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import { fetchCosmetics, getCachedCosmetics } from "../../Cosmetics";
import {
  ContextMenuEvent,
  DoBoatAttackEvent,
  DoBreakAllianceEvent,
  DoRequestAllianceEvent,
  DoTargetPlayerEvent,
  MouseMoveEvent,
  TouchEvent,
} from "../../InputHandler";
import { Platform } from "../../Platform";
import { uiIconUrl } from "../../sovnation/DaIcons";
import { chroniclerOf } from "../../story/Recorder";
import { shipLabel } from "../../story/ShipNames";
import { storyLang } from "../../story/Words";
import { themeProvider } from "../../theme/ThemeProvider";
import { TransformHandler } from "../../TransformHandler";
import { UserSettings } from "../../UserSettings";
import {
  formatKeyForDisplay,
  getTranslatedPlayerTeamLabel,
  renderClock,
  renderDuration,
  renderPercent,
  translateText,
} from "../../Utils";
import { GameView, PlayerView, UnitView } from "../../view";
import { BarGlide } from "../BarGlide";
import { unitTypeName } from "../BuildCategories";
import { cardBadgeRow, influenceBadges } from "../InfluenceBadges";
import {
  EMOJI_ICON_KIND,
  getFirstPlacePlayer,
  getPlayerIcons,
  IMAGE_ICON_KIND,
} from "../PlayerIcons";
import { reachOf } from "../PointedAt";
import { wonderCard, WonderSpots } from "../WonderCard";
import { ShowPlayerChatEvent } from "./ChatModal";
import "./RelationSmiley";
import "../../components/OfIcon";
import { ShowPlayerEmojiMenuEvent } from "./EmojiTable";
import { ImmunityBarVisibleEvent } from "./ImmunityTimer";
import { CloseRadialMenuEvent } from "./RadialMenu";
import { SpawnBarVisibleEvent } from "./SpawnTimer";
import { visiblePlayerCard } from "./VisiblePlayerCard";
const soldierIconAquarius = assetUrl("images/SoldierIconAquarius.svg");

/** SovNation: the tone of a nation's mood toward me on the hover card. */
const MOOD_TONE: Record<NationMood, string> = {
  atWar: "is-bad",
  vengeful: "is-bad",
  watching: "is-warn",
  afraid: "is-good",
  tired: "is-good",
  calm: "",
};
const warshipIcon = assetUrl("images/BattleshipIconWhite.svg");
const boatIcon = assetUrl("images/BoatIconWhite.svg");
const cityIcon = assetUrl("images/CityIconWhite.svg");
const factoryIcon = assetUrl("images/FactoryIconWhite.svg");
const missileSiloIcon = assetUrl("images/MissileSiloIconWhite.svg");
const portIcon = assetUrl("images/PortIcon.svg");
const samLauncherIcon = assetUrl("images/SamLauncherIconWhite.svg");
const soldierIcon = assetUrl("images/SoldierIcon.svg");

function euclideanDistWorld(
  coord: { x: number; y: number },
  tileRef: TileRef,
  game: GameView,
): number {
  const x = game.x(tileRef);
  const y = game.y(tileRef);
  const dx = coord.x - x;
  const dy = coord.y - y;
  return Math.sqrt(dx * dx + dy * dy);
}

function distSortUnitWorld(coord: { x: number; y: number }, game: GameView) {
  return (a: UnitLike, b: UnitLike) => {
    const distA = euclideanDistWorld(coord, a.tile(), game);
    const distB = euclideanDistWorld(coord, b.tile(), game);
    return distA - distB;
  };
}

/** Ships the hover panel finds anywhere within 50 tiles over the sea. */
const NAVAL_HOVER_TYPES = [
  UnitType.Warship,
  UnitType.AircraftCarrier,
  UnitType.Submarine,
  UnitType.TradeShip,
  UnitType.TransportShip,
];
/** Units the hover panel names when the cursor is right on them. */
const HOVER_UNIT_TYPES = [
  ...NAVAL_HOVER_TYPES,
  UnitType.FighterJet,
  UnitType.CargoPlane,
  UnitType.TransportPlane,
  UnitType.Army,
];
const UNIT_TYPE_KEY: Partial<Record<UnitType, string>> = {
  [UnitType.Warship]: "warship",
  [UnitType.AircraftCarrier]: "aircraft_carrier",
  [UnitType.Submarine]: "submarine",
  [UnitType.TradeShip]: "trade_ship",
  [UnitType.TransportShip]: "boat",
  [UnitType.FighterJet]: "fighter_jet",
  [UnitType.CargoPlane]: "cargo_plane",
  [UnitType.TransportPlane]: "transport_plane",
  [UnitType.Army]: "army",
};

/** The icon drawn on a hovered unit's card. */
const UNIT_ICON: Partial<Record<UnitType, OfIconName>> = {
  [UnitType.Warship]: "warship",
  [UnitType.AircraftCarrier]: "carrier",
  [UnitType.Submarine]: "submarine",
  [UnitType.TradeShip]: "trade-ship",
  [UnitType.TransportShip]: "boat",
  [UnitType.FighterJet]: "airport",
  [UnitType.CargoPlane]: "airport",
  [UnitType.TransportPlane]: "airlift",
  [UnitType.Army]: "army",
};

@customElement("player-info-overlay")
export class PlayerInfoOverlay extends LitElement implements Controller {
  @property({ type: Object })
  public game!: GameView;

  @property({ type: Object })
  public eventBus!: EventBus;

  @property({ type: Object })
  public transform!: TransformHandler;

  @state()
  private player: PlayerView | null = null;
  /** The tile the panel was shown for; the action buttons act on it. */
  private tile: TileRef | null = null;
  /** What I can do to the hovered player, for its action buttons. */
  @state() private playerActions: {
    player: PlayerView;
    requestAlliance: boolean;
    breakAlliance: boolean;
    target: boolean;
    boat: boolean;
  } | null = null;
  private playerActionsFor: PlayerView | null = null;
  private playerActionsFetchedAt = 0;
  /** Bumped per fetch and per action I take; older answers are dropped. */
  private playerActionsVersion = 0;

  @state()
  private playerProfile: PlayerProfile | null = null;
  /** Whose profile `playerProfile` is, so another country never shows it. */
  private playerProfileFor: PlayerView | null = null;
  private playerProfileAt = 0;

  @state()
  private unit: UnitView | null = null;
  /** The wonder of the world under the cursor, by its number. */
  @state()
  private wonder: number | null = null;
  private wonders: { of: GameView; spots: WonderSpots } | null = null;

  @state()
  private _isInfoVisible: boolean = false;

  @state()
  private spawnBarVisible = false;
  @state()
  private immunityBarVisible = false;

  private _isActive = false;
  private readonly troopGlide = new BarGlide();
  // The player the troop bar was last drawn for.
  private troopBarPlayer: PlayerView | null = null;

  private userSettings = new UserSettings();

  // The shortcut buttons (chat and emoji on the left, player actions on the
  // right, and the panel width they need) only show on wide screens with a
  // mouse: narrower, the wider panel covers other HUD like the leaderboard,
  // and touch devices have no keyboard shortcut to show.
  // Not in a replay: there is nothing to do to a recorded player, and the
  // replay viewer's myPlayer() is a ReplayPlayerView, which has no actions().
  private showShortcutButtons(): boolean {
    return (
      window.innerWidth >= 1200 &&
      !Platform.isTouch &&
      !this.game.config().isReplay()
    );
  }

  private get barOffset(): number {
    return (this.spawnBarVisible ? 7 : 0) + (this.immunityBarVisible ? 7 : 0);
  }

  private lastMouseUpdate = 0;
  private initGeneration = 0;
  private eventUnsubscribers: Array<() => void> = [];

  private onBus<T extends GameEvent>(
    eventType: EventConstructor<T>,
    handler: (event: T) => void,
  ): void {
    const bus = this.eventBus;
    bus?.on(eventType, handler);
    this.eventUnsubscribers.push(() => bus?.off?.(eventType, handler));
  }

  private unsubscribeBus(): void {
    for (const unsub of this.eventUnsubscribers) {
      unsub();
    }
    this.eventUnsubscribers = [];
  }

  init(): () => void {
    this.unsubscribeBus();
    const gen = ++this.initGeneration;
    this.onBus(MouseMoveEvent, (e: MouseMoveEvent) => this.onMouseEvent(e));
    this.onBus(ContextMenuEvent, (e: ContextMenuEvent) =>
      this.maybeShow(e.x, e.y),
    );
    this.onBus(TouchEvent, (e: TouchEvent) => this.maybeShow(e.x, e.y));
    this.onBus(CloseRadialMenuEvent, () => this.hide());
    // The pointer left the window (to another app, the browser bar): the
    // card goes with it rather than stay over the map.
    const onOut = (e: MouseEvent) => {
      if (e.relatedTarget === null) this.hide();
    };
    const onBlur = () => this.hide();
    document.addEventListener("mouseout", onOut);
    window.addEventListener("blur", onBlur);
    this.eventUnsubscribers.push(() => {
      document.removeEventListener("mouseout", onOut);
      window.removeEventListener("blur", onBlur);
    });
    this.onBus(SpawnBarVisibleEvent, (e) => {
      this.spawnBarVisible = e.visible;
    });
    this.onBus(ImmunityBarVisibleEvent, (e) => {
      this.immunityBarVisible = e.visible;
    });
    this.onBus(DoRequestAllianceEvent, (e) =>
      this.markActionTaken(e.tile, "requestAlliance"),
    );
    this.onBus(DoBreakAllianceEvent, (e) =>
      this.markActionTaken(e.tile, "breakAlliance"),
    );
    this.onBus(DoTargetPlayerEvent, (e) =>
      this.markActionTaken(e.tile, "target"),
    );
    this._isActive = true;
    return () => {
      if (gen === this.initGeneration) {
        this.dispose();
      }
    };
  }

  dispose(): void {
    this.initGeneration++;
    this.unsubscribeBus();
    this.playerActionsVersion++;
    this.playerActionsFor = null;
    this.pointerOnPanel = false;
    this.spawnBarVisible = false;
    this.immunityBarVisible = false;
    this.player = null;
    this.tile = null;
    this.playerActions = null;
    this.playerProfile = null;
    this.playerProfileFor = null;
    this.unit = null;
    this.wonder = null;
    this.wonders = null;
    this._isInfoVisible = false;
    this._isActive = false;
    this.requestUpdate();
  }

  // Once I act on the shown player (button or keybind), drop that button
  // right away: the game only sees the intent a turn later, so asking now
  // would still offer it. The next refresh, a second later, shows the real
  // state. A keybind (no tile) acts under the cursor, which is the shown
  // player unless the pointer is on the panel.
  private markActionTaken(
    tile: TileRef | undefined,
    action: "requestAlliance" | "breakAlliance" | "target",
  ) {
    const actions = this.playerActions;
    if (!actions || actions.player !== this.player) return;
    const onShownPlayer =
      tile === undefined
        ? this._isInfoVisible && !this.pointerOnPanel
        : tile === this.tile;
    if (!onShownPlayer) return;
    this.playerActionsVersion++;
    this.playerActionsFetchedAt = Date.now();
    this.playerActions = { ...actions, [action]: false };
  }

  // While the pointer is on the panel (moving to its emoji button), keep the
  // target: mouse moves still arrive from the window, and the tile under the
  // panel would otherwise retarget or hide it.
  private pointerOnPanel = false;
  private onPanelEnter = () => (this.pointerOnPanel = true);
  private onPanelLeave = () => (this.pointerOnPanel = false);

  private onMouseEvent(event: MouseMoveEvent) {
    if (PlayerInfoOverlay.cornerMode()) {
      this.onCornerMove(event.x, event.y);
      return;
    }
    if (this.pointerOnPanel) {
      return;
    }
    const now = Date.now();
    if (now - this.lastMouseUpdate < 100) {
      return;
    }
    this.lastMouseUpdate = now;
    this.maybeShow(event.x, event.y);
  }

  /**
   * SovNation (Tymor, 21 Dec 2026: "en bas dans un coin, pas à côté du
   * curseur"): on a wide screen the card has its own place, the bottom left
   * corner. It names what is under the cursor and goes as soon as the cursor
   * leaves the map for the HUD or the window. It takes no clicks: its actions
   * are the keys it lists and the right-click menu.
   */
  private static cornerMode(): boolean {
    return (
      typeof matchMedia === "function" &&
      matchMedia("(min-width: 64rem)").matches
    );
  }

  private cursor = { x: 0, y: 0 };
  private trailing: number | null = null;
  private lastCornerContent: TemplateResult | null = null;

  /** Whether the cursor is over the map itself, not over a piece of HUD. */
  private static overMap(x: number, y: number): boolean {
    const el = document.elementFromPoint(x, y);
    return (
      el === null ||
      el.id === "game-input-overlay" ||
      el instanceof HTMLCanvasElement
    );
  }

  private onCornerMove(x: number, y: number) {
    this.cursor = { x, y };
    if (!PlayerInfoOverlay.overMap(x, y)) {
      if (this.trailing !== null) clearTimeout(this.trailing);
      this.trailing = null;
      if (this._isInfoVisible) this.hide();
      return;
    }
    // What is under the cursor is looked up at most every 60 ms, and once
    // more when the cursor stops, so the card never names what it left.
    const now = Date.now();
    const wait = 60 - (now - this.lastMouseUpdate);
    if (wait > 0) {
      this.trailing ??= window.setTimeout(() => {
        this.trailing = null;
        this.lastMouseUpdate = Date.now();
        if (PlayerInfoOverlay.overMap(this.cursor.x, this.cursor.y)) {
          this.maybeShow(this.cursor.x, this.cursor.y);
        }
      }, wait);
      return;
    }
    this.lastMouseUpdate = now;
    this.maybeShow(x, y);
  }

  public hide() {
    this.pointerOnPanel = false;
    this.setVisible(false);
    this.unit = null;
    this.wonder = null;
    this.player = null;
    this.terrainNote = null;
    this.stopped = null;
  }

  /** The building under the cursor that an EMP missile or a strike stopped. */
  private stopped: UnitView | null = null;

  private stoppedAt(at: { x: number; y: number }): UnitView | null {
    // About its own size on screen, at any zoom.
    const reach = Math.max(4, 18 / Math.max(this.transform.scale, 1e-3));
    const found = this.game
      .units(...Structures.types)
      .filter(
        (u) =>
          u.secondsOff() > 0 &&
          euclideanDistWorld(at, u.tile(), this.game) < reach,
      )
      .sort(distSortUnitWorld(at, this.game));
    return found[0] ?? null;
  }

  /**
   * SovNation: what makes the hovered spot hard going (mountains, snow, mud,
   * ice), as the text under `terrain_note`, or null on easy land. `seconds`
   * is how long the season keeps it so.
   */
  private terrainNote: { key: string; seconds: number | null } | null = null;

  private terrainNoteAt(tile: TileRef): PlayerInfoOverlay["terrainNote"] {
    const map = this.game as unknown as GameMap;
    const config = this.game.config();
    const ticks = this.game.ticks();
    const ground = config.groundAt(map, tile, ticks);
    const left = () => {
      if (!config.seasons()) return null;
      const t = ticksUntilChange(map, tile, ticks, config.seasonShift());
      return t === null ? null : Math.ceil(t / 10);
    };
    if (!this.game.isLand(tile)) {
      return ground === Ground.Snow ? { key: "ice", seconds: left() } : null;
    }
    const type = this.game.terrainType(tile);
    const mountain = type === TerrainType.Mountain;
    switch (ground) {
      case Ground.Polar:
        return { key: mountain ? "frozen_mountains" : "frozen", seconds: null };
      case Ground.Snow:
        return { key: mountain ? "snow_mountains" : "snow", seconds: left() };
      case Ground.Mud:
        return { key: "mud", seconds: left() };
    }
    if (mountain) return { key: "mountains", seconds: null };
    if (type === TerrainType.Highland)
      return { key: "highland", seconds: null };
    return null;
  }

  /** A submerged enemy submarine stays secret, as on the map. */
  private hiddenSub(u: UnitView): boolean {
    if (u.type() !== UnitType.Submarine || u.targetable()) return false;
    const me = this.game.myPlayer();
    return me === null || (u.owner() !== me && !me.isFriendly(u.owner()));
  }

  public maybeShow(x: number, y: number) {
    this.hide();
    const worldCoord = this.transform.screenToWorldCoordinates(x, y);
    if (!this.game.isValidCoord(worldCoord.x, worldCoord.y)) {
      return;
    }

    const tile = this.game.ref(worldCoord.x, worldCoord.y);
    if (!tile) return;

    const owner = this.game.owner(tile);
    this.terrainNote = this.terrainNoteAt(tile);

    // SovNation: a ship, plane or army under the cursor (within ~18 screen
    // px) names its owner first, over land as over sea.
    // From space none of them shows: only the countries do.
    const fromSpace = this.transform.onGlobe();
    this.stopped = fromSpace ? null : this.stoppedAt(worldCoord);
    const { scale } = this.transform;
    const hovered = fromSpace
      ? []
      : this.game
          .units(...HOVER_UNIT_TYPES)
          .filter(
            (u) =>
              u.isActive() &&
              !this.hiddenSub(u) &&
              euclideanDistWorld(worldCoord, u.tile(), this.game) <
                reachOf(u.type(), scale),
          )
          .sort(distSortUnitWorld(worldCoord, this.game));
    if (hovered.length > 0) {
      this.unit = hovered[0];
      this.setVisible(true);
      return;
    }

    if (!fromSpace) {
      if (this.wonders?.of !== this.game) {
        this.wonders = { of: this.game, spots: new WonderSpots(this.game) };
      }
      this.wonder = this.wonders.spots.under(
        worldCoord.x + 0.5,
        worldCoord.y + 0.5,
        this.transform.scale,
      );
      if (this.wonder !== null) {
        this.terrainNote = null;
        this.setVisible(true);
        return;
      }
    }

    if (owner && owner.isPlayer()) {
      this.player = owner as PlayerView;
      this.tile = tile;
      if (
        this.playerProfileFor !== this.player ||
        Date.now() - this.playerProfileAt > 400
      ) {
        this.fetchProfile(this.player);
      }
      this.refreshPlayerActions(this.player, tile);
      this.setVisible(true);
    } else if (!this.game.isLand(tile)) {
      if (fromSpace) return;
      const units = this.game
        .units(...NAVAL_HOVER_TYPES)
        .filter(
          (u) =>
            !this.hiddenSub(u) &&
            euclideanDistWorld(worldCoord, u.tile(), this.game) < 50,
        )
        .sort(distSortUnitWorld(worldCoord, this.game));

      if (units.length > 0) {
        this.unit = units[0];
        this.setVisible(true);
      } else if (this.terrainNote !== null) {
        // The ice: who it stops and who it carries.
        this.setVisible(true);
      }
    } else if (this.terrainNote !== null) {
      // Wild hard land: the panel tells only how hard it is.
      this.setVisible(true);
    }
  }

  // Asks what I can do to the hovered player when it changes, and at most
  // once a second while it stays (alliances and boat reach change in play).
  private refreshPlayerActions(player: PlayerView, tile: TileRef) {
    const myPlayer = this.game.myPlayer();
    if (!myPlayer || player === myPlayer || !this.showShortcutButtons()) {
      return;
    }
    // No buttons while players spawn (the game would drop the actions), or
    // once the shown tile has changed hands (the answer would be about its
    // new owner).
    if (this.game.inSpawnPhase() || this.game.owner(tile) !== player) {
      this.playerActionsVersion++;
      this.playerActionsFor = null;
      this.playerActions = null;
      return;
    }
    const now = Date.now();
    if (
      this.playerActionsFor === player &&
      now - this.playerActionsFetchedAt < 1000
    ) {
      return;
    }
    this.playerActionsFor = player;
    this.playerActionsFetchedAt = now;
    const version = ++this.playerActionsVersion;
    myPlayer
      .actions(tile, [UnitType.TransportShip])
      .then((actions) => {
        if (version !== this.playerActionsVersion) return;
        const can = actions.interaction;
        this.playerActions = {
          player,
          requestAlliance: can?.canSendAllianceRequest ?? false,
          breakAlliance: can?.canBreakAlliance ?? false,
          target: can?.canTarget ?? false,
          boat: actions.buildableUnits.some(
            (u) => u.type === UnitType.TransportShip && u.canBuild !== false,
          ),
        };
      })
      .catch((error) => {
        console.warn("Failed to check player actions:", error);
      });
  }

  /** Asks the game for the player's relations and, for a nation, its stance. */
  private fetchProfile(target: PlayerView) {
    this.playerProfileAt = Date.now();
    void target.profile().then((p) => {
      if (!this._isActive || this.player !== target) return;
      this.playerProfile = p;
      this.playerProfileFor = target;
    });
  }

  /** SovNation: how the hovered nation looks at me, and its temper. */
  private nationStance(
    player: PlayerView,
  ): { mood: NationMood; temper: NationTemperament | "power" } | null {
    const me = this.game.myPlayer();
    if (!me || player === me || player.type() !== PlayerType.Nation) {
      return null;
    }
    const stance =
      this.playerProfileFor === player ? this.playerProfile?.stance : undefined;
    if (stance === undefined) return null;
    return {
      mood: stance.moods[me.smallID()] ?? "calm",
      temper: stance.power === true ? "power" : stance.temperament,
    };
  }

  tick() {
    // A player who died while the mouse rested on them: the card would keep
    // showing a country that is no longer on the map.
    if (this._isInfoVisible && this.player?.isAlive?.() === false) {
      this.hide();
      return;
    }
    // The wheel took us up to the globe over a ship or a plane: neither
    // shows from there.
    if (this._isInfoVisible && this.unit !== null && this.transform.onGlobe()) {
      this.hide();
      return;
    }
    // A nation's mood changes while the mouse rests on it.
    if (
      this._isInfoVisible &&
      this.player?.type() === PlayerType.Nation &&
      Date.now() - this.playerProfileAt > 1000
    ) {
      this.fetchProfile(this.player);
    }
    // Keep the action buttons current while the mouse rests on a player.
    if (this._isInfoVisible && this.player && this.tile !== null) {
      this.refreshPlayerActions(this.player, this.tile);
    }
    this.requestUpdate();
  }

  setVisible(visible: boolean) {
    this._isInfoVisible = visible;
    this.requestUpdate();
  }

  /** What the card shows, to tell a new target from the same one. */
  private targetKey(): string | null {
    if (this.unit !== null) return `u${this.unit.id()}`;
    if (this.wonder !== null) return `w${this.wonder}`;
    if (this.player !== null) return `p${this.player.smallID()}`;
    if (this.terrainNote !== null) return `t${this.terrainNote.key}`;
    return null;
  }

  private getPlayerNameColor(isFriendly: boolean): string {
    if (isFriendly) return "text-green-500";
    return "text-white";
  }

  private getRelationSmiley(
    player: PlayerView,
    myPlayer: PlayerView | null | undefined,
  ): TemplateResult | string {
    if (!myPlayer || myPlayer === player || player.type() !== PlayerType.Nation)
      return "";
    // SovNation: a nation shows its mood toward me rather than a smiley.
    const stance = this.nationStance(player);
    if (stance !== null) {
      return html`<span
        class="sov-mood-word is-${stance.mood} text-xs font-sans font-semibold whitespace-nowrap shrink-0"
        title=${translateText(`sovnation.stance.why_${stance.mood}`)}
        >${translateText(`sovnation.stance.mood_${stance.mood}`)}</span
      >`;
    }
    const relation =
      this.playerProfile?.relations[myPlayer.smallID()] ?? Relation.Neutral;
    if (relation === Relation.Neutral) return "";
    return html`<relation-smiley .relation=${relation}></relation-smiley>`;
  }

  private getRelationName(relation: Relation): string {
    switch (relation) {
      case Relation.Hostile:
        return translateText("relation.hostile");
      case Relation.Distrustful:
        return translateText("relation.distrustful");
      case Relation.Neutral:
        return translateText("relation.neutral");
      case Relation.Friendly:
        return translateText("relation.friendly");
      default:
        return translateText("relation.default");
    }
  }

  private displayUnitCount(player: PlayerView, type: UnitType, icon: string) {
    if (this.game.config().isUnitDisabled(type)) return "";
    // SovNation: only what the country has; a row of zeros is noise.
    const count = player.totalUnitLevels(type);
    if (count === 0) return "";
    return html`<div
      class="flex items-center justify-center gap-0.5 lg:gap-1 p-0.5 lg:p-1 border rounded-md border-gray-500 text-[10px] lg:text-xs w-9 lg:w-12 h-6 lg:h-7"
      translate="no"
    >
      <img src=${icon} class="w-3 h-3 lg:w-4 lg:h-4 object-contain shrink-0" />
      <span>${count}</span>
    </div>`;
  }

  private allianceExpirationText(alliance: AllianceView) {
    const { expiresAt } = alliance;
    const remainingTicks = expiresAt - this.game.ticks();
    if (isPermanentAlliance(remainingTicks)) return "";
    let remainingSeconds = 0;
    if (remainingTicks > 0) {
      remainingSeconds = Math.max(0, Math.floor(remainingTicks / 10)); // 10 ticks per second
    }
    return renderDuration(remainingSeconds);
  }

  private renderPlayerNameIcons(icons: ReturnType<typeof getPlayerIcons>) {
    if (icons.length === 0) {
      return html``;
    }

    return html`<span class="flex items-center gap-1 shrink-0">
      ${icons.map((icon) =>
        icon.kind === EMOJI_ICON_KIND && icon.text
          ? html`<span class="h-4 w-4 font-mono text-sm shrink-0" translate="no"
              >${icon.text}</span
            >`
          : icon.kind === IMAGE_ICON_KIND && icon.src
            ? html`<img src=${icon.src} alt="" class="w-4 h-4 shrink-0" />`
            : html``,
      )}
    </span>`;
  }

  /**
   * Returns a CSS font-size value for the player name that scales down when
   * icon pressure + name length would overflow the available row width.
   * Uses calc(var(--text-lg) * scale) so the result always respects the
   * CSS variable; min is var(--text-lg)/2, max is var(--text-lg).
   */
  private getNameFontSize(params: {
    nameLength: number;
    iconCount: number;
    hasFlag: boolean;
    hasBetrayal: boolean;
    hasAlliance: boolean;
    typeAndTeamLen: number;
  }): { fontSize: string; isAllianceWrapped: boolean } {
    const {
      nameLength,
      iconCount,
      hasFlag,
      hasBetrayal,
      hasAlliance,
      typeAndTeamLen,
    } = params;

    // Approximate char-widths each element occupies at --text-lg.
    const DESKTOP_PRESSURE = {
      perIcon: 2.0,
      icon: 0.5,
      flag: 3.5,
      betrayal: 4.2,
      alliance: 6.7,
      allianceWrapped: 3.9,
    } as const;

    const MOBILE_PRESSURE = {
      perIcon: 2.2,
      icon: 0.5,
      flag: 4.2,
      betrayal: 4.6,
      alliance: 8.6,
      allianceWrapped: 4.8,
    } as const;

    const width = window.innerWidth;
    const isDesktop = width >= 1024;

    const PRESSURE = isDesktop ? DESKTOP_PRESSURE : MOBILE_PRESSURE;

    // Convert text-xs (12px) mono chars to name font mono chars:
    // Desktop (text-lg = 18px): ratio is 12/18 = 0.666 + gap(8px/10.8px = 0.74)
    // Mobile (text-sm = 14px): ratio is 12/14 = 0.857 + gap(4px/8.4px = 0.47)
    const typeAndTeamPressure = isDesktop
      ? typeAndTeamLen * (12 / 18) + 8 / 10.8
      : typeAndTeamLen * (12 / 14) + 4 / 8.4;

    const basePressure =
      typeAndTeamPressure +
      iconCount * PRESSURE.perIcon +
      (iconCount ? PRESSURE.icon : 0) +
      (hasFlag ? PRESSURE.flag : 0) +
      (hasBetrayal ? PRESSURE.betrayal : 0);

    let capacity: number;

    if (width < 640) {
      // Below 640px, overlay 100% viewport width.
      // space grows dynamically with width
      capacity = 28.1 + (Math.max(360, width) - 360) * 0.119;
    } else if (width < 768) {
      // 640px - 767px: sm:w-[500px], troop col w-28
      // space = 376px / 8.4px = 44.8 chars.
      capacity = 44.8;
    } else if (width < 1024) {
      // 768px - 1023px: sm:w-[500px],  troop col md:w-36
      // space = 344px / 8.4px = 41.0 chars.
      capacity = 41.0;
    } else {
      // >= 1024px: sm:w-[500px], font-size text-lg (18px, 10.8px/char).
      // space = 336px / 10.8px = 31.1 chars. The shortcut buttons, when
      // shown, bring their own panel width (34px left, 64px right), so they
      // don't change this.
      capacity = 31.1;
    }

    let isAllianceWrapped = false;
    let alliancePressure = hasAlliance ? PRESSURE.alliance : 0;
    let scale = (capacity - (basePressure + alliancePressure)) / nameLength;

    // If alliance active and font scale < 0.85
    // word-wrap alliance (icon & duration) to reduce width.
    if (hasAlliance && scale < 0.85) {
      isAllianceWrapped = true;
      alliancePressure = PRESSURE.allianceWrapped;
      scale = (capacity - (basePressure + alliancePressure)) / nameLength;
    }

    const textSize = isDesktop ? "lg" : "sm";
    const fontSize = `clamp(var(--text-${textSize}) * .65, var(--text-${textSize}) * ${scale.toFixed(3)}, var(--text-${textSize}))`;

    return { fontSize, isAllianceWrapped };
  }

  private renderShortcutButton(
    icon: string,
    title: string,
    keybind: string | undefined,
    onClick: () => void,
  ) {
    const key = keybind ? formatKeyForDisplay(keybind) : "";
    // Icon only, with the key as a corner badge, to keep the panel narrow.
    return html`<button
      class="relative flex items-center justify-center size-6.5 border rounded-md border-gray-500 hover:bg-white/10 cursor-pointer"
      title=${title}
      @click=${(e: MouseEvent) => {
        e.stopPropagation();
        onClick();
        this.hide();
      }}
    >
      <img src=${icon} alt="" class="size-5 object-contain" />
      ${
        key
          ? html`<span
              class="pointer-events-none absolute -bottom-1 -right-1 px-0.5 rounded-sm bg-gray-800 text-[9px] leading-tight font-mono text-gray-300"
              translate="no"
              >${key}</span
            >`
          : ""
      }
    </button>`;
  }

  private renderPlayerInfo(player: PlayerView) {
    const myPlayer = this.game.myPlayer();
    const isFriendly = myPlayer?.isFriendly(player);
    const isAllied = myPlayer?.isAlliedWith(player);
    const traitorTicks = player.getTraitorRemainingTicks();
    let allianceHtml: TemplateResult | null = null;
    let betrayalHtml: TemplateResult | null = null;
    const firstPlace = getFirstPlacePlayer(this.game);
    const playerIcons = getPlayerIcons({ game: this.game, player, firstPlace });
    const maxTroops = this.game.config().maxTroops(player);
    const attackingTroops = player
      .outgoingAttacks()
      .map((a) => a.troops)
      .reduce((a, b) => a + b, 0);
    const totalTroops = player.troops();

    let playerType = "";
    switch (player.type()) {
      case PlayerType.Bot:
        playerType = translateText("player_type.bot");
        break;
      case PlayerType.Nation:
        playerType = translateText("player_type.nation");
        break;
      case PlayerType.Human:
        playerType = translateText("player_type.player");
        break;
    }
    const clanTag = this.game.teamClanTag(player.team());
    const playerTeam = getTranslatedPlayerTeamLabel(player.team(), clanTag);

    const typeLen = playerType.length;
    const hasTeam = playerTeam !== "" && player.type() !== PlayerType.Bot;
    const teamStr = clanTag ?? playerTeam;
    const teamLen = hasTeam ? teamStr.length + 2 : 0; // +2 for brackets

    // The column width is determined by the longest string in the flex-col
    const typeAndTeamLen = Math.max(typeLen, teamLen);

    const { fontSize, isAllianceWrapped } = this.getNameFontSize({
      nameLength: player.displayName().length,
      iconCount: playerIcons.length,
      hasFlag: !!player.cosmetics.flag,
      hasBetrayal: traitorTicks > 0,
      hasAlliance: isAllied ?? false,
      typeAndTeamLen,
    });

    if (isAllied) {
      const alliance = myPlayer
        ?.alliances()
        .find((alliance) => alliance.other === player.id());
      if (alliance !== undefined) {
        allianceHtml = isAllianceWrapped
          ? html`<div
              class="${
                traitorTicks === 0 ? "ml-auto" : ""
              } flex flex-col items-center gap-0 text-xs font-bold leading-none shrink-0"
            >
              <of-icon name="alliance" size="12"></of-icon>
              <span class="text-[10px] leading-tight"
                >${this.allianceExpirationText(alliance)}</span
              >
            </div>`
          : html`<div
              class="${
                traitorTicks === 0 ? "ml-auto" : ""
              } flex items-center mr-0 gap-1 text-xs font-bold leading-tight shrink-0"
            >
              <of-icon name="alliance" size="14"></of-icon>
              <span>${this.allianceExpirationText(alliance)}</span>
            </div>`;
      }
    }

    if (traitorTicks > 0) {
      betrayalHtml = html`<span class="flex ml-auto items-center shrink-0 "
        ><of-icon name="traitor" size="13" class="text-red-500"></of-icon>
        <span
          class="text-sm text-red-900 
          drop-shadow-[-.2px_-.2px_.8px_rgba(0,0,0,.7),.2px_.2px_.8px_rgba(0,0,0,.7)]"
        >
          ${renderDuration(Math.floor(traitorTicks / 10))} </span
        ><span></span
      ></span>`;
    }

    const keybinds = this.userSettings.keybinds(Platform.isMac);
    const backdrop = this.cardBackdropFor(player);

    return html`
      <div
        class="flex items-start gap-1 lg:gap-2 lg:flex-wrap p-1 lg:p-1.5${
          backdrop === undefined
            ? ""
            : " sm:[background-image:var(--card-backdrop)] bg-cover bg-center"
        }"
        style=${ifDefined(
          backdrop === undefined ? undefined : `--card-backdrop: ${backdrop}`,
        )}
      >
        ${
          myPlayer && this.showShortcutButtons()
            ? html`<div class="flex flex-col gap-1 self-center shrink-0">
                ${
                  player !== myPlayer
                    ? this.renderShortcutButton(
                        uiIconUrl("chat"),
                        translateText("player_panel.chat"),
                        keybinds.quickChat,
                        () =>
                          this.eventBus.emit(new ShowPlayerChatEvent(player)),
                      )
                    : ""
                }
                ${
                  // SovNation: nations and tribes get no emoji.
                  player === myPlayer || player.type() === PlayerType.Human
                    ? this.renderShortcutButton(
                        uiIconUrl("emoji"),
                        translateText("player_panel.emotes"),
                        keybinds.emojiMenu,
                        () =>
                          this.eventBus.emit(
                            new ShowPlayerEmojiMenuEvent(player),
                          ),
                      )
                    : ""
                }
              </div>`
            : ""
        }
        <!-- From lg the top row can squeeze the card (a big HUD size, a wide
             leaderboard), so it wraps rather than cut: below 460px here (the
             troops and the six unit counts side by side) the counts drop to
             a line of their own, then the name goes below the troops, then
             the side buttons wrap. -->
        <div
          class="flex flex-1 items-start self-stretch gap-1 lg:gap-2 lg:flex-wrap lg:@container lg:min-w-[min(9rem,100%)]"
        >
          <!-- Left: Gold & Troop bar -->
          <div class="flex flex-col gap-1 shrink-0 w-28 md:w-36 max-w-full">
            <div class="flex items-center gap-1">
              <div
                class="flex items-center justify-center px-1 py-0.5 border rounded-md border-yellow-400 font-bold text-yellow-400 text-sm lg:gap-1"
                translate="no"
              >
                <of-icon name="gold" size="12"></of-icon>
                <span class="px-0.5">${renderNumber(player.shownGold())}</span>
              </div>
              <div
                class="flex flex-1 flex-col items-center justify-center text-xs font-bold ${
                  attackingTroops > 0 ? "text-aquarius" : "text-white/40"
                } drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
                translate="no"
              >
                <span class="flex items-center gap-px leading-none text-xs"
                  ><img
                    class="w-2.5 h-2.5 inline-block ${
                      attackingTroops > 0
                        ? ""
                        : "brightness-0 invert opacity-40"
                    }"
                    src=${attackingTroops > 0 ? soldierIconAquarius : soldierIcon}
                    alt=""
                    aria-hidden="true"
                  />↑</span
                >
                <span class="tabular-nums leading-none text-sm mt-0.5"
                  >${renderTroops(attackingTroops)}</span
                >
              </div>
            </div>
            <div translate="no">
              ${this.renderTroopBar(player, totalTroops, attackingTroops, maxTroops)}
            </div>
          </div>
          <!-- Right: Player identity + Units below -->
          <div
            class="flex flex-col flex-1 justify-between self-stretch lg:@max-[460px]:contents"
          >
            <div
              class="flex items-center gap-1 lg:gap-2 lg:@max-[460px]:flex-1 lg:@max-[460px]:flex-wrap lg:@max-[460px]:self-center lg:@max-[460px]:min-w-24 font-bold text-sm lg:text-lg ${this.getPlayerNameColor(
                isFriendly ?? false,
              )}"
            >
              ${
                player.cosmetics.flag
                  ? html`<img
                      class="h-6 object-contain shrink-0"
                      src=${assetUrl(player.cosmetics.flag!)}
                    />`
                  : html``
              }
              <div class="shrink min-w-0">
                <span
                  class="font-mono inline-block leading-[1.2] wrap-anywhere"
                  style="font-size: ${fontSize}"
                  >${player.displayName()}</span
                >
              </div>
              ${this.getRelationSmiley(player, myPlayer)}
              ${
                playerTeam !== "" && player.type() !== PlayerType.Bot
                  ? html`<div
                      class="flex flex-col items-center leading-tight shrink-0"
                    >
                      <span
                        class="text-gray-400 text-xs font-mono font-normal whitespace-nowrap"
                        >${playerType}</span
                      >
                      <span
                        class="text-xs font-mono font-normal text-gray-400 whitespace-nowrap"
                        >[<span
                          style="color: ${themeProvider
                            .current()
                            .teamColor(player.team()!)
                            .toHex()}"
                          >${clanTag ?? playerTeam}</span
                        >]</span
                      >
                    </div>`
                  : html`<span
                      class="text-gray-400 text-xs font-mono font-normal shrink-0 whitespace-nowrap"
                      >${playerType}</span
                    >`
              }
              ${this.renderPlayerNameIcons(playerIcons)} ${betrayalHtml ?? ""}
              ${allianceHtml ?? ""}
            </div>
            <!-- The six counts take 308px in a row; short of that, two rows
                 of three. -->
            <div
              class="flex gap-0.5 lg:gap-1 items-center mt-0.5 lg:@max-[460px]:basis-full lg:@max-[460px]:flex-wrap lg:@max-[308px]:max-w-38"
            >
              ${this.displayUnitCount(player, UnitType.City, cityIcon)}
              ${this.displayUnitCount(player, UnitType.Factory, factoryIcon)}
              ${this.displayUnitCount(player, UnitType.Port, portIcon)}
              ${this.displayUnitCount(
                player,
                UnitType.MissileSilo,
                missileSiloIcon,
              )}
              ${this.displayUnitCount(
                player,
                UnitType.SAMLauncher,
                samLauncherIcon,
              )}
              ${this.displayUnitCount(player, UnitType.Warship, warshipIcon)}
            </div>
          </div>
        </div>
        ${
          myPlayer && this.showShortcutButtons()
            ? this.renderActionButtons(player, myPlayer, keybinds)
            : ""
        }
      </div>
    `;
  }

  // A card owner's background as CSS layers (shade over the art) for the info
  // row, or undefined. Shown only from 640px (the sm: class above), where the
  // overlay is a fixed-width panel and the row crops the centre band of the
  // 2800×400 art; a phone's full-width strip shows today's plain panel. Still
  // only: no effect layers here, beside a running game.
  private cardBackdropFor(player: PlayerView): string | undefined {
    const visible = visiblePlayerCard(
      this.game,
      player,
      this.userSettings.anonymousNames(),
    );
    if (visible?.card.background === undefined) return undefined;
    const cosmetics = getCachedCosmetics();
    if (cosmetics === null) {
      // Not loaded yet: shown from the next render once it is.
      this.requestCosmetics();
      return undefined;
    }
    // Only once the image has loaded; a broken one leaves today's row.
    const url = loadedCardBackgroundUrl(
      visible.card.background,
      cosmetics,
      this.onArtLoaded,
    );
    return url === null ? undefined : stillBackdropLayers(url);
  }

  private readonly onArtLoaded = () => this.requestUpdate();
  // A failed fetch is tried again by a later render.
  private readonly catalogueRequest = new CardCatalogueRequest(
    () => fetchCosmetics(),
    () => this.requestUpdate(),
  );
  private requestCosmetics(): void {
    this.catalogueRequest.request();
  }

  // Right side: what I can do to the player, each with its keybind. Request
  // and break alliance share a slot, as only one applies at a time. The
  // column keeps its width when empty, so the panel doesn't shift.
  private renderActionButtons(
    player: PlayerView,
    myPlayer: PlayerView,
    keybinds: Record<string, string>,
  ) {
    const can =
      player !== myPlayer && this.playerActions?.player === player
        ? this.playerActions
        : null;
    const tile = this.tile ?? undefined;
    const buttons: TemplateResult[] = [];
    if (can?.requestAlliance) {
      buttons.push(
        this.renderShortcutButton(
          uiIconUrl("alliance"),
          translateText("player_panel.send_alliance"),
          keybinds.requestAlliance,
          () =>
            this.eventBus.emit(new DoRequestAllianceEvent(tile, player.id())),
        ),
      );
    } else if (can?.breakAlliance) {
      buttons.push(
        this.renderShortcutButton(
          uiIconUrl("break-alliance"),
          translateText("player_panel.break_alliance"),
          keybinds.breakAlliance,
          () => this.eventBus.emit(new DoBreakAllianceEvent(tile, player.id())),
        ),
      );
    }
    if (can?.target) {
      buttons.push(
        this.renderShortcutButton(
          uiIconUrl("target"),
          translateText("player_panel.target"),
          keybinds.targetPlayer,
          () => this.eventBus.emit(new DoTargetPlayerEvent(tile, player.id())),
        ),
      );
    }
    if (can?.boat) {
      buttons.push(
        this.renderShortcutButton(
          boatIcon,
          translateText("user_setting.boat_attack"),
          keybinds.boatAttack,
          () => this.eventBus.emit(new DoBoatAttackEvent(tile)),
        ),
      );
    }
    return html`<div
      class="grid grid-rows-2 grid-flow-col auto-cols-max justify-end gap-1 self-center shrink-0 w-14 ms-auto"
    >
      ${buttons}
    </div>`;
  }

  // A troop fill ended its glide: once both have, the bar takes what changed
  // meanwhile.
  private onTroopGlideEnd = (event: TransitionEvent) => {
    if (!(event.target as Element).hasAttribute("data-troop-fill")) return;
    if (this.troopGlide.check(this.troopFills(), { ended: true })) {
      this.requestUpdate();
    }
  };

  private troopFills() {
    return this.querySelectorAll("[data-troop-fill]");
  }

  // The card hid, or shows another player's bar drawn anew: a glide that
  // can't run any more ends here.
  updated() {
    if (this.troopGlide.check(this.troopFills())) this.requestUpdate();
  }

  private renderTroopBar(
    player: PlayerView,
    totalTroops: number,
    attackingTroops: number,
    maxTroops: number,
  ) {
    const base = Math.max(maxTroops, 1);
    const greenPercentRaw = (totalTroops / base) * 100;
    const orangePercentRaw = (attackingTroops / base) * 100;

    const greenPercent = Math.max(0, Math.min(100, greenPercentRaw));
    const orangePercent = Math.max(
      0,
      Math.min(100 - greenPercent, orangePercentRaw),
    );
    // Another player's bar starts at their troops: gliding there from the
    // last one, it would lag behind the card's numbers.
    if (player !== this.troopBarPlayer) {
      this.troopGlide.forget();
      this.troopBarPlayer = player;
    }
    const {
      lengths: [green, out],
      glide,
    } = this.troopGlide.next([greenPercent, orangePercent]);
    const fill = `absolute inset-y-0 left-0 w-full origin-left ${
      glide ? "transition-transform duration-200 ease-out" : ""
    }`;

    return html`
      <div
        class="w-full h-5 lg:h-6 border border-gray-600 rounded-md bg-gray-900/60 overflow-hidden relative"
      >
        <div
          class="relative h-full"
          ?data-gliding=${glide}
          @transitionend=${this.onTroopGlideEnd}
          @transitioncancel=${this.onTroopGlideEnd}
        >
          <div
            data-troop-fill
            class="${fill} bg-sky-700"
            style="transform: scaleX(${green / 100});"
          ></div>
          <div
            data-troop-fill
            class="${fill} bg-malibu-blue"
            style="transform: translateX(${green}%) scaleX(${out / 100});"
          ></div>
        </div>
        <div
          class="absolute inset-0 flex items-center justify-between px-1.5 text-sm font-bold leading-none pointer-events-none"
          translate="no"
        >
          <span class="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            >${renderTroops(totalTroops)}</span
          >
          <span class="text-white drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]"
            >${renderTroops(maxTroops)}</span
          >
        </div>
        <img
          src=${soldierIcon}
          alt=""
          aria-hidden="true"
          width="14"
          height="14"
          class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 brightness-0 invert drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)] pointer-events-none"
        />
      </div>
    `;
  }

  /**
   * The card of a hovered ship, plane or army: its icon on its owner's
   * colour, what it is and whose (yours, an ally's), a health bar, the troops
   * it carries and where it is heading.
   */
  private renderUnitInfo(unit: UnitView) {
    const me = this.game.myPlayer();
    const owner = unit.owner();
    const relation =
      owner === me
        ? "you"
        : me !== null && me.isFriendly(owner)
          ? "ally"
          : "other";
    const maxHealth = unit.hasHealth()
      ? (this.game.config().unitInfo(unit.type()).maxHealth ?? 0)
      : 0;
    const health =
      maxHealth > 0 ? Math.max(0, Math.min(1, unit.health() / maxHealth)) : 0;
    const carries =
      unit.type() === UnitType.TransportShip ||
      unit.type() === UnitType.TransportPlane ||
      unit.type() === UnitType.Army;
    const heading = this.unitHeading(unit);
    const icon = UNIT_ICON[unit.type()];
    const type = translateText("unit_type." + UNIT_TYPE_KEY[unit.type()]);
    // A ship that made its name, or is on its way to one.
    const hero = chroniclerOf(this.game)?.hero(unit.id());
    const name = hero?.name ? shipLabel(hero.name, storyLang()) : null;
    return html`
      <div class="sov-unit-card" data-relation=${relation}>
        <div
          class="sov-unit-badge"
          style="--owner:${owner.territoryColor().toRgbString()}"
        >
          ${
            icon !== undefined
              ? html`<of-icon name=${icon} size="22"></of-icon>`
              : ""
          }
        </div>
        <div class="sov-unit-main">
          <div class="sov-unit-title">
            ${name ?? type}${
              name === null
                ? ""
                : html` <span class="sov-unit-kind">${type}</span>`
            }
          </div>
          <div class="sov-unit-owner">
            <span
              class="sov-unit-swatch"
              style="background:${owner.territoryColor().toRgbString()}"
            ></span>
            <span class="sov-unit-name">${owner.displayName()}</span>
            ${
              relation === "other"
                ? ""
                : html`<span class="sov-unit-tag"
                    >${translateText(`unit_info.${relation}`)}</span
                  >`
            }
          </div>
          ${
            maxHealth > 0
              ? html`<div
                  class="sov-unit-hp"
                  title=${translateText("unit_info.health")}
                >
                  <span class="sov-unit-health"
                    ><span
                      class="sov-unit-health-fill"
                      data-low=${health < 0.35}
                      style="width:${Math.round(health * 100)}%"
                    ></span
                  ></span>
                  <span class="sov-unit-hp-n">${unit.health()}</span>
                </div>`
              : ""
          }
          ${
            hero !== undefined || carries || heading !== null
              ? html`<div class="sov-unit-facts">
                  ${
                    hero !== undefined && hero.sunk > 0
                      ? html`<span
                          ><of-icon name="medal" size="12"></of-icon
                          >${translateText("unit_info.sunk", {
                            count: hero.sunk,
                          })}</span
                        >`
                      : ""
                  }
                  ${
                    hero !== undefined && hero.transports > 0
                      ? html`<span
                          ><of-icon name="boat" size="12"></of-icon
                          >${translateText("unit_info.boats_sunk", {
                            count: hero.transports,
                          })}</span
                        >`
                      : ""
                  }
                  ${
                    carries
                      ? html`<span
                          ><of-icon name="troops" size="12"></of-icon
                          >${renderTroops(unit.troops())}</span
                        >`
                      : ""
                  }
                  ${
                    heading !== null
                      ? html`<span
                          ><of-icon name="chevron-right" size="12"></of-icon
                          ><span
                            class="sov-unit-swatch"
                            style="background:${heading
                              .territoryColor()
                              .toRgbString()}"
                          ></span
                          >${heading.displayName()}</span
                        >`
                      : ""
                  }
                </div>`
              : ""
          }
        </div>
      </div>
    `;
  }

  /** Whose port or land a ship or army is making for, if anyone's. */
  private unitHeading(unit: UnitView): PlayerView | null {
    const targetId = unit.targetUnitId();
    if (targetId !== undefined) {
      const target = this.game.unit(targetId);
      const owner = target?.owner();
      if (owner !== undefined && owner !== unit.owner()) return owner;
    }
    const tile = unit.targetTile();
    if (tile === undefined) return null;
    const owner = this.game.owner(tile);
    return owner instanceof PlayerView && owner !== unit.owner() ? owner : null;
  }

  render() {
    // The onboarding tutorial keeps the screen to its own guide.
    if (!this._isActive || this.game.config().gameConfig().tutorial === true) {
      this.troopGlide.forget();
      return html``;
    }

    if (PlayerInfoOverlay.cornerMode()) return this.renderCornerCard();

    const containerClasses = this._isInfoVisible
      ? "opacity-100 visible pointer-events-auto"
      : "opacity-0 invisible pointer-events-none";

    // From lg it sits in the top HUD row (index.html), which shifts or narrows
    // it to clear the open leaderboard.
    return html`
      <div
        class="sov-hover-card max-lg:fixed max-lg:top-0 max-lg:left-0 max-lg:right-0 sm:max-lg:left-1/2 sm:max-lg:right-auto sm:max-lg:-translate-x-1/2 max-lg:z-[1001] lg:fixed lg:z-[1001]"
        style="margin-top: calc(${this.barOffset}px / var(--hud-zoom, 1) + var(--game-health-offset, 0px));"
        @click=${() => this.hide()}
        @contextmenu=${(e: MouseEvent) => e.preventDefault()}
      >
        <div
          class="hud-panel min-[1200px]:rounded-lg sm:rounded-b-lg text-white text-lg lg:text-base w-full ${
            this.unit !== null || this.wonder !== null
              ? "sm:w-[340px]"
              : this.showShortcutButtons()
                ? "sm:w-[598px]"
                : "sm:w-[500px]"
          } lg:max-w-full overflow-hidden ${containerClasses}"
          @mouseenter=${this.onPanelEnter}
          @mouseleave=${this.onPanelLeave}
        >
          ${this.player ? this.renderPlayerInfo(this.player) : ""}
          ${this.unit ? this.renderUnitInfo(this.unit) : ""}
          ${this.wonder !== null ? wonderCard(this.game, this.wonder) : ""}
          ${this.renderStoppedNote()} ${this.renderTerrainNote()}
        </div>
      </div>
    `;
  }

  /**
   * The corner card (cornerMode): what is under the cursor, in the art
   * direction's own look. While it fades out it keeps what it last
   * showed, instead of emptying as it goes.
   */
  private renderCornerCard() {
    let content: TemplateResult | null = null;
    if (this._isInfoVisible) {
      const key = this.targetKey() ?? "none";
      content = html`${keyed(
        key,
        html`<div class="sov-hc-body">
          ${this.player ? this.renderDaPlayer(this.player) : ""}
          ${this.unit ? this.renderUnitInfo(this.unit) : ""}
          ${this.wonder !== null ? wonderCard(this.game, this.wonder) : ""}
          ${this.renderStoppedNote()} ${this.renderTerrainNote()}
        </div>`,
      )}`;
      this.lastCornerContent = content;
    } else {
      content = this.lastCornerContent;
    }
    return html`<div
      class="sov-hc"
      aria-hidden=${this._isInfoVisible ? "false" : "true"}
    >
      <div
        class="sov-hc-card ${this._isInfoVisible ? "is-on" : ""} ${
          this.unit !== null || this.wonder !== null ? "is-unit" : ""
        }"
      >
        ${content ?? ""}
      </div>
    </div>`;
  }

  /** A country under the cursor: who, how strong, what it has, what to do. */
  private renderDaPlayer(player: PlayerView) {
    const me = this.game.myPlayer();
    const isMe = me !== null && player === me;
    const allied = !isMe && (me?.isAlliedWith(player) ?? false);
    const friendly = !isMe && (me?.isFriendly(player) ?? false);
    const traitorTicks = player.getTraitorRemainingTicks();
    const maxTroops = Math.max(1, this.game.config().maxTroops(player));
    const troops = player.troops();
    const out = player
      .outgoingAttacks()
      .map((a) => a.troops)
      .reduce((a, b) => a + b, 0);
    const land = Math.max(
      1,
      this.game.numLandTiles() - this.game.numTilesWithFallout(),
    );
    const share = (player.numTilesOwned() / land) * 100;

    let type = "";
    switch (player.type()) {
      case PlayerType.Bot:
        type = translateText("player_type.bot");
        break;
      case PlayerType.Nation:
        type = translateText("player_type.nation");
        break;
      case PlayerType.Human:
        type = translateText("player_type.player");
        break;
    }
    const clanTag = this.game.teamClanTag(player.team());
    const team =
      player.type() === PlayerType.Bot
        ? ""
        : (clanTag ?? getTranslatedPlayerTeamLabel(player.team(), clanTag));

    // One tag says where they stand with me; a nation says its mood.
    const stance = isMe ? null : this.nationStance(player);
    const peaceLeft = Math.ceil(
      ((me?.peaceUntil(player) ?? 0) - this.game.ticks()) / 10,
    );
    let tag: TemplateResult | string = "";
    if (isMe) {
      tag = html`<span class="sov-hc-tag is-me"
        >${translateText("unit_info.you")}</span
      >`;
    } else if (allied) {
      const alliance = me
        ?.alliances()
        .find((alliance) => alliance.other === player.id());
      const left = alliance ? this.allianceExpirationText(alliance) : "";
      tag = html`<span class="sov-hc-tag is-ally"
        ><of-icon name="alliance" size="12"></of-icon>${translateText(
          "unit_info.ally",
        )}${left ? html` · ${left}` : ""}</span
      >`;
    } else if (peaceLeft > 0) {
      tag = html`<span class="sov-hc-tag is-good"
        ><of-icon name="peace" size="12"></of-icon>${translateText(
          "unit_info.at_peace",
        )}
        · ${renderClock(peaceLeft)}</span
      >`;
    } else if (me?.isAtWarWith(player)) {
      tag = html`<span class="sov-hc-tag is-bad"
        >${translateText("unit_info.at_war")}</span
      >`;
    } else if (stance !== null) {
      tag = html`<span class="sov-hc-tag ${MOOD_TONE[stance.mood]}"
        >${translateText(`sovnation.stance.mood_${stance.mood}`)}</span
      >`;
    } else if (me && player.type() === PlayerType.Nation) {
      const relation =
        this.playerProfile?.relations[me.smallID()] ?? Relation.Neutral;
      if (relation !== Relation.Neutral) {
        const tone =
          relation === Relation.Hostile || relation === Relation.Distrustful
            ? "is-bad"
            : "is-good";
        tag = html`<span class="sov-hc-tag ${tone}"
          >${this.getRelationName(relation)}</span
        >`;
      }
    }

    const units: [UnitType, OfIconName][] = [
      [UnitType.City, "city"],
      [UnitType.Factory, "factory"],
      [UnitType.Port, "port"],
      [UnitType.MissileSilo, "missile-silo"],
      [UnitType.SAMLauncher, "sam-launcher"],
      [UnitType.Warship, "warship"],
    ];
    const chips = units
      .filter(([t]) => !this.game.config().isUnitDisabled(t))
      .map(([t, icon]) => [player.totalUnitLevels(t), icon] as const)
      .filter(([n]) => n > 0);

    const keybinds = this.userSettings.keybinds(Platform.isMac);
    const can =
      me && !isMe && this.playerActions?.player === player
        ? this.playerActions
        : null;
    const keys: [string | undefined, string][] = [];
    if (can?.requestAlliance)
      keys.push([
        keybinds.requestAlliance,
        translateText("player_panel.send_alliance"),
      ]);
    else if (can?.breakAlliance)
      keys.push([
        keybinds.breakAlliance,
        translateText("player_panel.break_alliance"),
      ]);
    if (can?.target)
      keys.push([keybinds.targetPlayer, translateText("player_panel.target")]);
    if (can?.boat)
      keys.push([
        keybinds.boatAttack,
        translateText("user_setting.boat_attack"),
      ]);

    const flag = player.cosmetics.flag;
    return html`
      <div
        class="sov-hc-player ${friendly ? "is-friend" : ""}"
        style="--nation:${player.territoryColor().toRgbString()}"
      >
        <div class="sov-hc-head">
          <span class="sov-hc-avatar"
            >${
              flag ? html`<img src=${assetUrl(flag)} alt="" />` : html`<i></i>`
            }</span
          >
          <span class="sov-hc-who">
            <b dir="auto">${player.displayName()}</b>
            <span class="sov-hc-meta"
              >${type}${
                stance
                  ? html` ·
                    ${translateText(`sovnation.stance.temper_${stance.temper}`)}`
                  : ""
              }${team ? html` · ${team}` : ""}</span
            >
          </span>
          ${tag}
        </div>
        ${
          stance
            ? html`<div
                class="sov-hc-mood ${peaceLeft > 0 ? "is-good" : MOOD_TONE[stance.mood]}"
              >
                ${translateText(
                  peaceLeft > 0
                    ? "sovnation.stance.why_peace"
                    : `sovnation.stance.why_${stance.mood}`,
                )}
              </div>`
            : ""
        }
        ${
          traitorTicks > 0
            ? html`<div class="sov-hc-traitor">
                <of-icon name="traitor" size="13"></of-icon>
                ${translateText("sovnation.hud.traitor_for", {
                  time: renderDuration(Math.floor(traitorTicks / 10)),
                })}
              </div>`
            : ""
        }
        ${cardBadgeRow(influenceBadges(this.game, player))}
        <div class="sov-hc-stats" translate="no">
          <span class="sov-hc-stat is-troops">
            <of-icon name="troops" size="14"></of-icon>
            <b class="da-num">${renderTroops(troops)}</b>
            <small>/ ${renderTroops(maxTroops)}</small>
            ${
              out > 0
                ? html`<small class="sov-hc-out">↑ ${renderTroops(out)}</small>`
                : ""
            }
          </span>
          <span class="sov-hc-stat is-gold">
            <of-icon name="gold" size="14"></of-icon>
            <b class="da-num">${renderNumber(player.shownGold())}</b>
          </span>
          <span class="sov-hc-stat is-land">
            <of-icon name="land" size="14"></of-icon>
            <b class="da-num">${renderPercent(share, share < 10 ? 1 : 0)}</b>
          </span>
        </div>
        <div class="sov-hc-bar" aria-hidden="true">
          <i style="width:${Math.min(100, (troops / maxTroops) * 100)}%"></i>
          <i
            class="is-out"
            style="width:${Math.min(100, (out / maxTroops) * 100)}%"
          ></i>
        </div>
        ${
          chips.length > 0
            ? html`<div class="sov-hc-units" translate="no">
                ${chips.map(
                  ([n, icon]) =>
                    html`<span
                      ><of-icon name=${icon} size="13"></of-icon>${n}</span
                    >`,
                )}
              </div>`
            : ""
        }
        ${
          keys.length > 0
            ? html`<div class="sov-hc-keys">
                ${keys.map(
                  ([key, label]) =>
                    html`<span
                      >${
                        key
                          ? html`<kbd class="da-key" translate="no"
                              >${formatKeyForDisplay(key)}</kbd
                            >`
                          : ""
                      }${label}</span
                    >`,
                )}
              </div>`
            : ""
        }
      </div>
    `;
  }

  /** The hovered building is stopped, and for how long. */
  private renderStoppedNote() {
    const building = this.stopped;
    const seconds = building?.secondsOff() ?? 0;
    if (building === null || seconds === 0 || this.unit !== null) return "";
    return html`<div
      data-terrain-note="stopped"
      class="flex items-center gap-2 px-3 py-1.5 text-sm text-sky-200 border-t border-white/10"
    >
      <of-icon name="warning" size="14"></of-icon>
      <span
        >${translateText("unit_info.off", {
          unit: unitTypeName(building.type()),
          seconds,
        })}</span
      >
    </div>`;
  }

  /** The hovered land's hardship, in one line under the panel's content. */
  private renderTerrainNote() {
    if (this.terrainNote === null || this.unit !== null) return "";
    const { key, seconds } = this.terrainNote;
    const ground =
      GROUND_RULES[
        key === "mud"
          ? Ground.Mud
          : key.startsWith("frozen")
            ? Ground.Polar
            : Ground.Snow
      ];
    return html`<div
      data-terrain-note
      class="flex items-center gap-2 px-3 py-1.5 text-sm text-sky-200 border-t border-white/10"
    >
      <of-icon name="warning" size="14"></of-icon>
      <span
        >${translateText(`terrain_note.${key}`, {
          loss: renderPercent(Math.round((ground.loss - 1) * 100)),
          slow: ground.slow.toLocaleString(
            document.documentElement.lang || undefined,
          ),
        })}${
          seconds === null
            ? ""
            : html` <span class="whitespace-nowrap opacity-70"
                >${translateText("terrain_note.left", {
                  time: renderDuration(seconds),
                })}</span
              >`
        }</span
      >
    </div>`;
  }

  createRenderRoot() {
    return this; // Disable shadow DOM to allow Tailwind styles
  }
}
