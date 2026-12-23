import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  NationTemperament,
  PlayerProfile,
  PlayerType,
  Relation,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { AllianceView } from "@sovnation/engine-api/game/GameUpdates";
import { isPermanentAlliance } from "@sovnation/engine-lib/configuration/Config";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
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
import { Controller } from "../../Controller";
import { fetchCosmetics, getCachedCosmetics } from "../../Cosmetics";
import {
  AlternateViewEvent,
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
import { themeProvider } from "../../theme/ThemeProvider";
import { TransformHandler } from "../../TransformHandler";
import type { UIState } from "../../UIState";
import { UserSettings } from "../../UserSettings";
import {
  formatKeyForDisplay,
  getTranslatedPlayerTeamLabel,
  renderClock,
  renderDuration,
  renderPercent,
  translateText,
} from "../../Utils";
import { GameView, PlayerView } from "../../view";
import { BarGlide } from "../BarGlide";
import { BUILD_CATEGORIES } from "../BuildCategories";
import { Forecasts } from "../here/Attack";
import { tell, type Told } from "../here/Here";
import { hereLines, sheetCard, shownLines } from "../here/HereCard";
import { HereLog } from "../here/HereLog";
import type { HereView, Look } from "../here/Look";
import { isSecret } from "../here/Movers";
import { isListed, ownedList } from "../here/Owned";
import { cardBadgeRow, influenceBadges } from "../InfluenceBadges";
import { nationAttitude, type NationAttitude } from "../NationAttitude";
import {
  EMOJI_ICON_KIND,
  getFirstPlacePlayer,
  getPlayerIcons,
  IMAGE_ICON_KIND,
} from "../PlayerIcons";
import { hasOtherPeople } from "../Refusal";
import { wonderSheet, WonderSpots } from "../WonderCard";
import { ShowPlayerChatEvent } from "./ChatModal";
import "./RelationSmiley";
import "../../components/OfIcon";
import { ShowPlayerEmojiMenuEvent } from "./EmojiTable";
import { ImmunityBarVisibleEvent } from "./ImmunityTimer";
import { CloseRadialMenuEvent } from "./RadialMenu";
import { SpawnBarVisibleEvent } from "./SpawnTimer";
import { visiblePlayerCard } from "./VisiblePlayerCard";
const soldierIconAquarius = assetUrl("images/SoldierIconAquarius.svg");

const warshipIcon = assetUrl("images/BattleshipIconWhite.svg");
const boatIcon = assetUrl("images/BoatIconWhite.svg");
const cityIcon = assetUrl("images/CityIconWhite.svg");
const factoryIcon = assetUrl("images/FactoryIconWhite.svg");
const missileSiloIcon = assetUrl("images/MissileSiloIconWhite.svg");
const portIcon = assetUrl("images/PortIcon.svg");
const samLauncherIcon = assetUrl("images/SamLauncherIconWhite.svg");
const soldierIcon = assetUrl("images/SoldierIcon.svg");

/** The cursor has stopped: the card says more after this long (ms). */
const REST_MS = 700;
/** ...and an attack is worth asking about after that long. */
const STOP_MS = 120;
/** Moved this far (pixels), it no longer rests. */
const REST_REACH = 40;
/** Below the corner card, and between it and the build bar (pixels). */
const CORNER_GAPS = 16 + 8;
/** What stays under a still cursor is looked at again this often (ticks). */
const LOOK_AGAIN = 5;

@customElement("player-info-overlay")
export class PlayerInfoOverlay extends LitElement implements Controller {
  @property({ type: Object })
  public game!: GameView;

  @property({ type: Object })
  public eventBus!: EventBus;

  @property({ type: Object })
  public transform!: TransformHandler;

  /** What the map draws; not there in every screen (HereView). */
  public view: HereView | null = null;
  /** The share of my army an attack takes. */
  public uiState: UIState | null = null;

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

  /** What is under the cursor; `player` is set when a country is all of it. */
  @state()
  private told: Told | null = null;
  /** The cursor stays: the card says all it knows. */
  @state()
  private rested = false;
  /** The study view is on (Space): only the countries, and all they own. */
  @state()
  private studied = false;
  /** ...and it does not fit under the build bar, for the country and in the
   *  window of `tightFor`. */
  @state()
  private tight = false;
  private tightFor = "";
  /** What this game's card remembers. */
  private notes: {
    of: GameView;
    log: HereLog;
    forecasts: Forecasts;
    wonders: WonderSpots;
  } | null = null;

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
    return window.innerWidth >= 1200 && this.canUseKeys();
  }

  // The corner card lists the keys as soon as it shows, below 1200 px too.
  private canUseKeys(): boolean {
    return !Platform.isTouch && !this.game.config().isReplay();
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
    this.onBus(AlternateViewEvent, (e) => {
      this.studied = e.alternateView;
      if (this._isInfoVisible) this.lookAgain();
    });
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
    this.studied = false;
    this.player = null;
    this.tile = null;
    this.playerActions = null;
    this.playerProfile = null;
    this.playerProfileFor = null;
    this.told = null;
    this.notes = null;
    this.stopRest();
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

  private static onGrowArrow(x: number, y: number): boolean {
    const el = document.elementFromPoint(x, y);
    return !!el?.closest(".sov-grow-arrow");
  }

  private onCornerMove(x: number, y: number) {
    this.cursor = { x, y };
    if (PlayerInfoOverlay.onGrowArrow(x, y)) return;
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
    this.stopRest();
    this.told = null;
    this.player = null;
  }

  // ---------------------------------------------------------------- resting

  /** Where the cursor was when it last stopped, and since when it is there. */
  private still = { x: 0, y: 0 };
  private stopTimer: number | null = null;
  private restTimer: number | null = null;

  private stopRest() {
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.stopTimer = this.restTimer = null;
    this.rested = false;
  }

  /** The cursor is at that point of the screen: how long will it stay? */
  private watchRest(x: number, y: number) {
    if (Math.hypot(x - this.still.x, y - this.still.y) > REST_REACH) {
      this.rested = false;
      this.still = { x, y };
    }
    if (this.stopTimer !== null) clearTimeout(this.stopTimer);
    if (this.restTimer !== null) clearTimeout(this.restTimer);
    this.stopTimer = window.setTimeout(() => this.askForecast(), STOP_MS);
    this.restTimer = window.setTimeout(() => {
      this.restTimer = null;
      this.still = { x, y };
      this.rested = true;
    }, REST_MS);
  }

  /** What an attack would cost where the cursor is, asked of the engine. */
  private askForecast() {
    const me = this.game.myPlayer();
    if (
      !this._isInfoVisible ||
      this.told?.asks !== true ||
      this.tile === null ||
      !me?.isAlive()
    ) {
      return;
    }
    const share = this.uiState?.attackRatio ?? 0.2;
    this.notesOf().forecasts.ask(me, this.tile, me.troops() * share);
  }

  private notesOf() {
    const { game } = this;
    if (this.notes?.of !== game) {
      this.notes = {
        of: game,
        log: new HereLog(game),
        forecasts: new Forecasts(game, () => {
          if (this._isInfoVisible) this.lookAgain();
        }),
        wonders: new WonderSpots(game),
      };
    }
    return this.notes;
  }

  // ---------------------------------------------------------------- looking

  /** The point of the map last looked at (tiles). */
  private at = { x: 0, y: 0 };
  /** ...and the tick it was looked at. */
  private lookedAt = 0;

  public maybeShow(x: number, y: number) {
    this.at = this.transform.screenToWorldCoordinatesFloat(x, y);
    this.show();
    if (this._isInfoVisible) this.watchRest(x, y);
  }

  /** The same place, a moment later: what is there moved, or the map did. */
  private lookAgain() {
    if (PlayerInfoOverlay.cornerMode()) {
      const { x, y } = this.cursor;
      // On the arrow that enlarges a building, the card stays on it.
      if (PlayerInfoOverlay.onGrowArrow(x, y)) return this.show();
      if (!PlayerInfoOverlay.overMap(x, y)) return this.hide();
      this.at = this.transform.screenToWorldCoordinatesFloat(x, y);
    }
    this.show();
  }

  private show() {
    const { game, at, transform } = this;
    this.lookedAt = game.ticks();
    const [tx, ty] = [Math.floor(at.x), Math.floor(at.y)];
    if (!game.isValidCoord(tx, ty)) return this.hide();
    const tile = game.ref(tx, ty);
    if (!tile) return this.hide();
    const { log, forecasts, wonders } = this.notesOf();
    const look: Look = {
      ...{ game, tile, log, forecasts, x: at.x, y: at.y },
      me: game.myPlayer(),
      // From space and in the study view only the countries show.
      scale: transform.onGlobe() || this.studied ? 0 : transform.scale,
      view: this.view,
      before: this.told?.subject?.key ?? null,
      wide: PlayerInfoOverlay.cornerMode(),
    };
    const told = tell(look, () => {
      const n = wonders.under(at.x, at.y, transform.scale);
      return n === null ? null : wonderSheet(game, n);
    });
    if (told === null) return this.hide();
    if (told.subject?.key !== this.told?.subject?.key) this.rested = false;
    this.told = told;
    this.tile = tile;
    this.player = told.subject === null ? told.country : null;
    if (this.player !== null) {
      if (
        this.playerProfileFor !== this.player ||
        Date.now() - this.playerProfileAt > 400
      ) {
        this.fetchProfile(this.player);
      }
      this.refreshPlayerActions(this.player, tile);
    }
    this.setVisible(true);
  }

  // Asks what I can do to the hovered player when it changes, and at most
  // once a second while it stays (alliances and boat reach change in play).
  private refreshPlayerActions(player: PlayerView, tile: TileRef) {
    const myPlayer = this.game.myPlayer();
    const offered = PlayerInfoOverlay.cornerMode()
      ? this.canUseKeys()
      : this.showShortcutButtons();
    if (!myPlayer || player === myPlayer || !offered) return;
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
          target: (can?.canTarget ?? false) && hasOtherPeople(this.game),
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
  ): (NationAttitude & { temper: NationTemperament | "power" }) | null {
    const profile =
      this.playerProfileFor === player ? this.playerProfile : null;
    const attitude = nationAttitude(this.game, player, profile);
    const stance = profile?.stance;
    if (attitude === null || stance === undefined) return null;
    return {
      ...attitude,
      temper: stance.power === true ? "power" : stance.temperament,
    };
  }

  tick() {
    // A replay's or an editor's screen may tick before it has a game.
    if (!this._isActive || !this.game) return;
    this.notesOf().log.tick();
    if (!this._isInfoVisible) return;
    // A player who died while the mouse rested on them: the card would keep
    // showing a country that is no longer on the map.
    if (this.player?.isAlive?.() === false) {
      this.hide();
      return;
    }
    const age = Math.abs(this.game.ticks() - this.lookedAt);
    if (age >= LOOK_AGAIN && !this.pointerOnPanel) {
      this.lookAgain();
      this.askForecast();
      return;
    }
    if (this.player === null) return;
    // A nation's mood changes while the mouse rests on it.
    if (
      this.player.type() === PlayerType.Nation &&
      Date.now() - this.playerProfileAt > 1000
    ) {
      this.fetchProfile(this.player);
    }
    // Keep the action buttons current while the mouse rests on a player.
    if (this.tile !== null) {
      this.refreshPlayerActions(this.player, this.tile);
    }
    this.requestUpdate();
  }

  /** How tall the corner card may be under the build bar, in pixels. */
  private room = "none";
  /** The size of the window it was measured in. */
  private roomOf = "";

  private roomUnderBar(): string {
    const bar = document.querySelector(".sov-dock")?.getBoundingClientRect();
    if (bar === undefined || bar.height === 0) return "none";
    const zoom =
      parseFloat(getComputedStyle(this).getPropertyValue("--hud-scale")) || 1;
    return `${Math.floor((innerHeight - bar.bottom) / zoom) - CORNER_GAPS}px`;
  }

  setVisible(visible: boolean) {
    // Measured as it appears, and when the window has changed under it.
    const size = `${innerWidth}x${innerHeight}`;
    if (visible && (!this._isInfoVisible || size !== this.roomOf)) {
      this.room = this.roomUnderBar();
      this.roomOf = size;
    }
    this._isInfoVisible = visible;
    this.requestUpdate();
  }

  /** Every country tries the full names again, then the short list. */
  protected willUpdate() {
    const what = `${this.studied} ${this.player?.smallID()} ${this.room}`;
    if (what === this.tightFor) return;
    this.tightFor = what;
    this.tight = false;
  }

  private fitOwned() {
    if (!this.studied || this.tight || !this._isInfoVisible) return;
    const body = this.querySelector(".sov-hc-body");
    if (body !== null && body.scrollHeight > body.clientHeight) {
      this.tight = true;
    }
  }

  /**
   * What the card shows, to tell a new target from the same one: from a place
   * to the next the words change in their place, without a fuss.
   */
  private targetKey(): string {
    const subject = this.told?.subject ?? null;
    if (subject === null) return `p${this.player?.smallID()}`;
    return /^[ubw]\d/.test(subject.key) ? subject.key : "here";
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
        class="sov-mood-word ${stance.tone} text-xs font-sans font-semibold whitespace-nowrap shrink-0"
        title=${stance.why}
        >${stance.word}</span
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
    this.fitLines();
    this.fitOwned();
  }

  /** Under a tall country block, only the lines there is room for, whole. */
  private fitLines() {
    if (!this._isInfoVisible || this.player === null) return;
    const box = this.querySelector(".sov-hc-player ~ .sov-here-lines");
    if (box === null) return;
    const lines = [...box.children] as HTMLElement[];
    const mood = this.querySelector<HTMLElement>(".sov-hc-mood");
    for (const el of [mood, ...lines]) {
      if (el?.style.display) el.style.display = "";
    }
    if (box.scrollHeight <= box.clientHeight) return;
    // What an attack costs matters more than why they are cross.
    const first = lines[0].getBoundingClientRect().bottom;
    if (mood !== null && first > box.getBoundingClientRect().bottom + 1) {
      mood.style.display = "none";
    }
    const { bottom } = box.getBoundingClientRect();
    const ends = lines.map((el) => el.getBoundingClientRect().bottom);
    lines.forEach((el, i) => {
      if (ends[i] > bottom + 1) el.style.display = "none";
    });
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
            this.player === null
              ? "sm:w-[340px]"
              : this.showShortcutButtons()
                ? "sm:w-[598px]"
                : "sm:w-[500px]"
          } lg:max-w-full overflow-hidden ${containerClasses}"
          @mouseenter=${this.onPanelEnter}
          @mouseleave=${this.onPanelLeave}
        >
          ${this.player ? this.renderPlayerInfo(this.player) : ""}
          ${this.renderHere()}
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
      content = html`${keyed(
        this.targetKey(),
        html`<div class="sov-hc-body">
          ${this.player ? this.renderDaPlayer(this.player) : ""}
          ${this.renderHere()}
        </div>`,
      )}`;
      this.lastCornerContent = content;
    } else {
      content = this.lastCornerContent;
    }
    return html`<div
      class="sov-hc"
      style=${`--sov-hc-room:${this.room}`}
      aria-hidden=${this._isInfoVisible ? "false" : "true"}
    >
      <div
        class="sov-hc-card ${this._isInfoVisible ? "is-on" : ""} ${
          this.told?.subject ? "is-unit" : ""
        } ${this.rested ? "is-full" : ""}"
      >
        ${content ?? ""}
      </div>
    </div>`;
  }

  /** The thing under the cursor, or what else there is under a country. */
  private renderHere() {
    const { told } = this;
    if (told === null) return "";
    const lines = shownLines(told, this.rested);
    return told.subject === null
      ? hereLines(lines, this.game.myPlayer())
      : sheetCard(told.subject, lines, this.game, told.country);
  }

  /** A country under the cursor: who, how strong, what it has, what to do. */
  private renderDaPlayer(player: PlayerView) {
    // Who has fallen only watches: no mood toward them, nothing to order.
    const mine = this.game.myPlayer();
    const me = mine?.isAlive() === true ? mine : null;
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
    // Whole percents, so the bar rests between two of them (BarGlide.ts).
    const home = Math.round(Math.min(100, (troops / maxTroops) * 100));
    const gone = Math.round(Math.min(100 - home, (out / maxTroops) * 100));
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
    const stance = isMe || me === null ? null : this.nationStance(player);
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
      tag = html`<span class="sov-hc-tag ${stance.tone}">${stance.word}</span>`;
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

    // Everything a country can own, in the build bar's order; the study view
    // tells its buildings by name. Not the enemy submarines under water: the
    // map keeps them secret too.
    const secret = player
      .units(UnitType.Submarine)
      .filter((u) => !u.isUnderConstruction() && isSecret(u, me))
      .reduce((n, u) => n + u.level(), 0);
    const chips = BUILD_CATEGORIES.flatMap((c) => c.items)
      .filter((i) => i.counted && !this.game.config().isUnitDisabled(i.type))
      .filter((i) => !this.studied || !isListed(i.type))
      .map(
        ({ type: t, icon }) =>
          [
            player.totalUnitLevels(t) - (t === UnitType.Submarine ? secret : 0),
            icon,
          ] as const,
      )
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
        class="sov-hc-player ${friendly ? "is-friend" : ""} ${
          this.tight ? "is-tight" : ""
        }"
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
          stance && !this.studied
            ? html`<div class="sov-hc-mood ${stance.tone}">${stance.why}</div>`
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
          <i style="transform:scaleX(${home / 100})"></i>
          <i
            class="is-out"
            style="transform:translateX(${home}%) scaleX(${gone / 100})"
          ></i>
        </div>
        ${this.studied ? ownedList(player, this.tight) : ""}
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
          keys.length > 0 && !this.studied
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

  createRenderRoot() {
    return this; // Disable shadow DOM to allow Tailwind styles
  }
}
