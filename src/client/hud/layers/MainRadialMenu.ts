import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  PlayerActions,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import { EventBus } from "@sovnation/shared/EventBus";
import { Controller } from "../../Controller";
import {
  CloseViewEvent,
  ContextMenuEvent,
  DoDonateGoldEvent,
  DoDonateTroopsEvent,
  ShowBuildMenuEvent,
} from "../../InputHandler";
import { TransformHandler } from "../../TransformHandler";
import { UIState } from "../../UIState";
import { GameView, PlayerView } from "../../view";
import { bankMeant, BRIDGE_HALF, deckAt } from "../BridgeAt";
import { influenceDesk } from "../Influence";
import { clickedLand } from "../Overseas";
import { giftRefusal, showRefusal } from "../Refusal";
import { fleetDesk } from "../SeaOrders";
import { PlayerActionHandler } from "./PlayerActionHandler";
import { emptyPlayerActions, PlayerPanel } from "./PlayerPanel";
import { CloseRadialMenuEvent, RadialMenu } from "./RadialMenu";
import { buildWheel } from "./RadialMenuElements";
import { Ring, type WheelParams } from "./WheelItems";
import { askAhead } from "./WheelSea";
import { newSpot, readSpot, refreshSpot, type WheelSpot } from "./WheelSpot";

/** A click this close to a building on screen (px) means that building. */
const BUILDING_REACH_PX = 16;
const BUILDING_REACH_TILES = { min: 5, max: 30 };

/** The right click: reads the spot, opens the wheel on it, keeps it fresh. */
export class MainRadialMenu implements Controller {
  private radialMenu: RadialMenu;
  private playerActionHandler: PlayerActionHandler;

  private clickedTile: TileRef | null = null;
  /**
   * Identifies the menu request a pending action query belongs to. Closing the
   * menu (or opening a new one) replaces it, so a response that arrives late
   * is dropped instead of reopening a menu the player already dismissed.
   */
  private menuRequest: object | null = null;
  private pendingDonations = new Set<object>();
  /** What the engine allowed where the wheel is open. */
  private lastActions: PlayerActions | null = null;
  /** What was found out around that click. */
  private spot: WheelSpot = newSpot();

  getTickIntervalMs() {
    return 500;
  }

  constructor(
    private eventBus: EventBus,
    private game: GameView,
    private transformHandler: TransformHandler,
    private uiState: UIState,
    private playerPanel: PlayerPanel,
  ) {
    this.radialMenu = new RadialMenu(this.eventBus, () => this.readAgain());
    this.playerActionHandler = new PlayerActionHandler(
      this.eventBus,
      this.uiState,
    );
  }

  init() {
    this.radialMenu.init();
    // The engine says what an Influence costs a moment after the ring asked,
    // and in a pause no tick reads it again.
    influenceDesk(this.game).listen(() => this.readAgain());
    fleetDesk(this.game).listen(() => this.readAgain());
    this.eventBus.on(CloseViewEvent, () => {
      this.menuRequest = null;
      this.pendingDonations.clear();
    });
    this.eventBus.on(CloseRadialMenuEvent, () => {
      this.menuRequest = null;
      this.pendingDonations.clear();
    });
    this.eventBus.on(ContextMenuEvent, (event) =>
      this.openAt(event.x, event.y),
    );
    // Straight to what can be built or launched there.
    this.eventBus.on(ShowBuildMenuEvent, (event) =>
      this.openAt(event.x, event.y, [Ring.Build, Ring.Bomb]),
    );
    this.eventBus.on(DoDonateTroopsEvent, (e) =>
      this.donateAt(e.x, e.y, (myPlayer, recipient, actions) => {
        if (this.refuseGift(recipient, actions, "troops")) return;
        this.playerActionHandler.handleDonateTroops(
          recipient,
          Math.floor(this.uiState.attackRatio * myPlayer.troops()),
        );
      }),
    );
    this.eventBus.on(DoDonateGoldEvent, (e) =>
      this.donateAt(e.x, e.y, (myPlayer, recipient, actions, tile) => {
        if (this.refuseGift(recipient, actions, "gold")) return;
        this.playerPanel.openSendGoldModal(actions, tile, recipient, false);
      }),
    );
  }

  /** Opens the wheel, on the ring of the first of `rings` it has there. */
  private openAt(x: number, y: number, rings: readonly string[] = []) {
    const request = {};
    this.menuRequest = request;
    this.pendingDonations.clear();
    const worldCoords = this.transformHandler.screenToWorldCoordinates(x, y);
    if (!this.game.isValidCoord(worldCoords.x, worldCoords.y)) {
      return;
    }
    this.spot = newSpot();
    const clickedTile = this.meant(this.game.ref(worldCoords.x, worldCoords.y));
    this.clickedTile = clickedTile;
    this.lastActions = null;

    // Spectators (replay, dead, pre-spawn): skip the action radial and open
    // the read-only PlayerPanel directly when right-clicking on a player.
    if (this.game.isSpectator()) {
      if (this.game.owner(clickedTile).isPlayer()) {
        this.playerPanel.show(emptyPlayerActions(), clickedTile);
      }
      return;
    }

    const myPlayer = this.game.myPlayer();
    if (myPlayer === null) return;
    this.lookAround(myPlayer, clickedTile, request);
    // What the fleet could do there is asked at the same time: the wheel
    // opens with it, and nothing in it moves a moment later.
    const nothing = emptyPlayerActions();
    Promise.all([
      myPlayer.actions(clickedTile),
      this.game.inSpawnPhase()
        ? undefined
        : askAhead(this.params(myPlayer, nothing, clickedTile)),
    ])
      .then(([actions]) => {
        // A tap or click elsewhere can close the menu while this query is in
        // flight. Its late result must not reopen the menu over eg. a build preview.
        if (this.menuRequest !== request) return;
        this.read(myPlayer, actions, clickedTile);
        this.radialMenu.showRadialMenu(x, y);
        rings.some((id) => this.radialMenu.openSubMenu(id));
      })
      .catch((error) => {
        console.warn("Failed to load radial menu actions:", error);
      });
  }

  /**
   * On the water: the deck of a bridge stands for the bridge, and the edge of
   * a small island for the island.
   */
  private meant(tile: TileRef): TileRef {
    const me = this.game.myPlayer();
    if (me === null || this.game.isLand(tile)) return tile;
    const deck = deckAt(
      this.game,
      tile,
      Math.max(BRIDGE_HALF, this.reach() / 2),
    );
    if (deck !== null) {
      this.spot.deck = deck;
      return bankMeant(this.game, me, deck);
    }
    return clickedLand(
      this.game,
      me.smallID(),
      tile,
      this.transformHandler.scale,
    );
  }

  /**
   * Finds my borders around the click. The wheel opens without waiting for
   * them: what they add comes a moment later.
   */
  private lookAround(myPlayer: PlayerView, tile: TileRef, request: object) {
    if (this.game.inSpawnPhase()) return;
    readSpot(this.spot, this.game, myPlayer, tile, this.reach())
      .then(() => {
        if (this.menuRequest === request) this.readAgain();
      })
      .catch((error) => {
        console.warn("Failed to look around the click:", error);
      });
  }

  /** Reads again what may have changed since the engine was last asked. */
  private readAgain() {
    const myPlayer = this.game.myPlayer();
    if (!this.radialMenu.isMenuVisible() || myPlayer === null) return;
    if (this.clickedTile === null || this.lastActions === null) return;
    this.read(myPlayer, this.lastActions, this.clickedTile);
  }

  /** How far from a building a click still means it, in tiles. */
  private reach(): number {
    const reach = Math.round(
      BUILDING_REACH_PX / Math.max(0.1, this.transformHandler.scale),
    );
    return Math.max(
      BUILDING_REACH_TILES.min,
      Math.min(BUILDING_REACH_TILES.max, reach),
    );
  }

  /** Says why a gift would not arrive; false when it would. */
  private refuseGift(
    recipient: PlayerView,
    actions: PlayerActions,
    gift: "gold" | "troops",
  ): boolean {
    const refusal = giftRefusal(
      this.game,
      recipient,
      actions.interaction,
      gift,
    );
    showRefusal(refusal);
    return refusal !== null;
  }

  // The donate keybinds do what the radial menu's donate buttons do, which it
  // only offers on a connected friendly player.
  private donateAt(
    x: number,
    y: number,
    donate: (
      myPlayer: PlayerView,
      recipient: PlayerView,
      actions: PlayerActions,
      tile: TileRef,
    ) => void,
  ) {
    if (this.game.isSpectator() || this.game.inSpawnPhase()) return;
    const myPlayer = this.game.myPlayer();
    if (myPlayer === null) return;
    const cell = this.transformHandler.screenToWorldCoordinates(x, y);
    if (!this.game.isValidCoord(cell.x, cell.y)) return;
    const tile = this.game.ref(cell.x, cell.y);
    const owner = this.game.owner(tile);
    if (!owner.isPlayer()) return;
    const recipient = owner as PlayerView;
    if (!recipient.isFriendly(myPlayer) || recipient.isDisconnected()) {
      if (recipient !== myPlayer && recipient.type() !== PlayerType.Human) {
        showRefusal({ key: "ai_not_a_player" });
      }
      return;
    }
    const request = {};
    this.pendingDonations.add(request);
    myPlayer
      .actions(tile)
      .then((actions) => {
        if (!this.pendingDonations.delete(request)) return;
        if (this.game.owner(tile) !== recipient) return;
        if (!recipient.isFriendly(myPlayer) || recipient.isDisconnected()) {
          return;
        }
        donate(myPlayer, recipient, actions, tile);
      })
      .catch((error) => {
        this.pendingDonations.delete(request);
        console.warn("Failed to check donate actions:", error);
      });
  }

  /** What the wheel shows of `tile`, from what the engine allows there. */
  private read(myPlayer: PlayerView, actions: PlayerActions, tile: TileRef) {
    this.lastActions = actions;
    this.radialMenu.setModel(buildWheel(this.params(myPlayer, actions, tile)));
  }

  private params(
    myPlayer: PlayerView,
    playerActions: PlayerActions,
    tile: TileRef,
  ): WheelParams {
    const owner = this.game.owner(tile);
    return {
      myPlayer,
      selected: owner.isPlayer() ? (owner as PlayerView) : null,
      tile,
      playerActions,
      game: this.game,
      playerActionHandler: this.playerActionHandler,
      playerPanel: this.playerPanel,
      eventBus: this.eventBus,
      uiState: this.uiState,
      reach: this.reach(),
      spot: this.spot,
    };
  }

  async tick() {
    if (!this.radialMenu.isMenuVisible() || this.clickedTile === null) return;
    const myPlayer = this.game.myPlayer();
    if (myPlayer === null) return;
    const tile = this.clickedTile;
    const request = this.menuRequest;
    Promise.all([
      myPlayer.actions(tile),
      refreshSpot(this.spot, this.game, myPlayer),
    ])
      .then(([actions]) => {
        if (request === null || this.menuRequest !== request) return;
        this.read(myPlayer, actions, tile);
      })
      .catch((error) => {
        console.warn("Failed to refresh radial menu actions:", error);
      });
  }
}
