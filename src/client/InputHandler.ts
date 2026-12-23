import { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  MAX_UPGRADE_AMOUNT,
  PlayerBuildableUnitType,
  PlayerID,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { EventBus, GameEvent } from "@sovnation/shared/EventBus";
import { favoriteSlotForKey } from "./EmojiKeys";
import {
  BUILD_CATEGORIES,
  BuildBarChangedEvent,
  digitOfCode,
  isBulkBuyable,
} from "./hud/BuildCategories";
import { PanelOpenedEvent } from "./hud/OnePanel";
import { Platform } from "./Platform";
import { playCue } from "./sound/CuePlayer";
import { armedOrder, armOrder, UIState } from "./UIState";
import {
  KEYBINDS_KEY,
  USER_SETTINGS_CHANGED_EVENT,
  UserSettings,
} from "./UserSettings";

import { ReplaySpeedMultiplier } from "./utilities/ReplaySpeedMultiplier";
import { GameView, UnitView } from "./view";

export class MouseUpEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** SovNation: a click on the water at `tile` that no ship had a use for. */
export class SeaClickEvent implements GameEvent {
  constructor(public readonly tile: TileRef) {}
}

export class MouseOverEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}
export class TouchEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/**
 * Event emitted when one or more warships are selected or deselected.
 * For single selection: unit is set, units is empty.
 * For multi selection: units contains all selected warships, unit is null.
 * For deselection: isSelected is false.
 */
export class UnitSelectionEvent implements GameEvent {
  constructor(
    public readonly unit: UnitView | null,
    public readonly isSelected: boolean,
    public readonly units: UnitView[] = [],
  ) {}
}

/** A drag begun on the map stays the map's, whatever it passes over. */
function isOverHud({ buttons, target }: PointerEvent): boolean {
  return (
    buttons === 0 &&
    target instanceof Element &&
    !(target instanceof HTMLCanvasElement) &&
    target.id !== "game-input-overlay" &&
    document.getElementById("game-input-overlay") !== null
  );
}

export class MouseDownEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class MouseMoveEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
    /** Over a panel, where a click is not for the map. */
    public readonly overHud = false,
  ) {}
}

export class ContextMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** A press of the study view's key that leaves it open. */
export const SHORT_PRESS_MS = 260;

/** Zoom sensitivity: scale is divided by `1 + delta / ZOOM_DELTA_DIVISOR`. */
export const ZOOM_DELTA_DIVISOR = 600;

export class ZoomEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
    public readonly delta: number,
  ) {}
}

export class DragEvent implements GameEvent {
  constructor(
    public readonly deltaX: number,
    public readonly deltaY: number,
  ) {}
}

/** The study view (every country in its colour, with all it owns), on or off. */
export class AlternateViewEvent implements GameEvent {
  constructor(public readonly alternateView: boolean) {}
}

export class CloseViewEvent implements GameEvent {}

/**
 * Marks a click that the radial menu's overlay forwarded to a layer below it.
 * The layer uses this to tell a forwarded tap apart from a real press, which
 * the browser handles itself.
 */
export const FORWARDED_CLICK = "forwardedFromRadialOverlay";
/** Marks a click forwarded by the radial overlay that originated from touch. */
export const FORWARDED_TOUCH_CLICK = "forwardedTouchFromRadialOverlay";

export function isForwardedClick(event: Event): boolean {
  return (
    (event as unknown as Record<string, unknown>)[FORWARDED_CLICK] === true
  );
}

export function isForwardedTouchClick(event: Event): boolean {
  return (
    (event as unknown as Record<string, unknown>)[FORWARDED_TOUCH_CLICK] ===
    true
  );
}

export class RefreshGraphicsEvent implements GameEvent {}

export class ToggleRenderDebugGuiEvent implements GameEvent {}

export class TogglePerformanceOverlayEvent implements GameEvent {}

export class ToggleStructureEvent implements GameEvent {
  constructor(
    public readonly structureTypes: PlayerBuildableUnitType[] | null,
  ) {}
}

export function highlightTypesForUnit(
  unitType: PlayerBuildableUnitType,
): PlayerBuildableUnitType[] {
  switch (unitType) {
    case UnitType.AtomBomb:
    case UnitType.HydrogenBomb:
      return [UnitType.MissileSilo, UnitType.SAMLauncher];
    case UnitType.Warship:
    case UnitType.AircraftCarrier:
    case UnitType.Submarine:
      return [UnitType.Port];
    case UnitType.MIRV:
      return [UnitType.MissileSilo];
    // Any building launches it, and any building is a target.
    case UnitType.EmpMissile:
      return [...Structures.types];
    case UnitType.Bomber:
      return [UnitType.Airport, UnitType.AircraftCarrier];
    default:
      return [unitType];
  }
}

export class ConfirmGhostStructureEvent implements GameEvent {
  /**
   * Drops the ghost afterwards whether it built or not, instead of keeping
   * it when it can't build there or when it's a nuke kept for another launch.
   */
  constructor(public readonly endsPlacement = false) {}
}

export class TouchGhostPlacementEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class TouchGhostPlacementSelectEvent implements GameEvent {}

export class TouchGhostPlacementMoveEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class TouchGhostPlacementDragStartEvent implements GameEvent {
  public handled = false;

  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class SwapRocketDirectionEvent implements GameEvent {
  constructor(public readonly rocketDirectionUp: boolean) {}
}

/** Emitted while the user is drawing a shift+drag selection rectangle */
export class WarshipSelectionBoxUpdateEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the user releases the mouse after drawing a selection rectangle */
export class WarshipSelectionBoxCompleteEvent implements GameEvent {
  constructor(
    public readonly startX: number,
    public readonly startY: number,
    public readonly endX: number,
    public readonly endY: number,
  ) {}
}

/** Emitted when the selection box is cancelled (e.g. Escape or no drag) */
export class WarshipSelectionBoxCancelEvent implements GameEvent {}

/** Emitted when the player triggers select-all-warships hotkey */
export class SelectAllWarshipsEvent implements GameEvent {}

/** Emitted when a touch long-press is detected (shows crosshair indicator) */
export class TouchLongPressStartEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class ShowBuildMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}
export class ShowEmojiMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** Toggles quick chat for the player at screen position (x, y). */
export class ShowChatMenuEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** Toggles the player info panel for the player at screen position (x, y). */
export class ShowPlayerPanelEvent implements GameEvent {
  constructor(
    public readonly x: number | null,
    public readonly y: number | null,
  ) {}
}

/** The donate keybinds: donate to the player at screen position (x, y). */
export class DoDonateTroopsEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class DoDonateGoldEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

/** Emitted by the emoji table whenever it opens or closes. */
export class EmojiTableVisibleEvent implements GameEvent {
  constructor(public readonly visible: boolean) {}
}

/** A favorites slot's key was pressed while the emoji table is open. */
export class EmojiKeyEvent implements GameEvent {
  constructor(public readonly slot: number) {}
}

// The player actions below act on the tile under the cursor (their
// keybinds), or on `tile` when given (the player info panel's buttons).
// `playerID` is the player the panel showed: if the tile has changed hands
// since, the action is dropped rather than hitting its new owner.

export class DoBoatAttackEvent implements GameEvent {
  constructor(public readonly tile?: TileRef) {}
}

/**
 * SovNation G: pressed (down) or let go. While it is held, the troops come
 * to the cursor (ClientGameRunner), and a gauge says how many
 * (ArmyOrdersController).
 */
export class ArmyHoldEvent implements GameEvent {
  constructor(
    public readonly down: boolean,
    /** Called off (Esc, H): the troops go back to the borders. */
    public readonly cancelled = false,
  ) {}
}

/** SovNation H: spread the army evenly on all the borders. */
export class SpreadArmyEvent implements GameEvent {}

/** SovNation Z: opens or folds the Operations board. */
export class ToggleOperationsEvent implements GameEvent {}

/** Opens the build list on `type`, in hand when it can be bought. */
export class OpenBuildEvent implements GameEvent {
  constructor(public readonly type: PlayerBuildableUnitType) {}
}

/** The digits of an Influence of the build bar: puts it in hand. */
export class PickInfluenceEvent implements GameEvent {
  constructor(public readonly kind: InfluenceKind) {}
}

/** A digit pressed while the Operations board is open: its n-th order. */
export class PickOperationEvent implements GameEvent {
  constructor(public readonly digit: number) {}
}

export class DoRetaliateAttackEvent implements GameEvent {}

export class DoRequestAllianceEvent implements GameEvent {
  constructor(
    public readonly tile?: TileRef,
    public readonly playerID?: PlayerID,
  ) {}
}

export class DoBreakAllianceEvent implements GameEvent {
  constructor(
    public readonly tile?: TileRef,
    public readonly playerID?: PlayerID,
  ) {}
}

export class DoTargetPlayerEvent implements GameEvent {
  constructor(
    public readonly tile?: TileRef,
    public readonly playerID?: PlayerID,
  ) {}
}

export class AttackRatioEvent implements GameEvent {
  constructor(public readonly attackRatio: number) {}
}

export class ReplaySpeedChangeEvent implements GameEvent {
  constructor(public readonly replaySpeedMultiplier: ReplaySpeedMultiplier) {}
}

export class TogglePauseIntentEvent implements GameEvent {}

/** The solo test panel: a paused game goes on by this many ticks, no more. */
export class StepTurnsEvent implements GameEvent {
  constructor(public readonly turns: number) {}
}

export class GameSpeedUpIntentEvent implements GameEvent {}

export class GameSpeedDownIntentEvent implements GameEvent {}

export class CenterCameraEvent implements GameEvent {
  constructor() {}
}

export class AutoUpgradeEvent implements GameEvent {
  constructor(
    public readonly x: number,
    public readonly y: number,
  ) {}
}

export class ToggleCoordinateGridEvent implements GameEvent {
  constructor(public readonly enabled: boolean) {}
}

export class TickMetricsEvent implements GameEvent {
  constructor(
    public readonly tickExecutionDuration?: number,
    public readonly tickDelay?: number,
  ) {}
}

interface KeybindEntry {
  handler: (e: KeyboardEvent) => void;
  conditions: Array<(e: KeyboardEvent) => boolean>;
  ignoreShift?: boolean;
}

/**
 * WebKit's non-standard `GestureEvent`, fired for trackpad pinch in Safari.
 * Other browsers synthesize a ctrl+wheel event instead, handled in onScroll.
 * Not in `lib.dom.d.ts`, so declared here.
 *
 * @see https://developer.apple.com/library/archive/documentation/AppleApplications/Reference/SafariWebContent/HandlingEvents/HandlingEvents.html
 */
interface WebKitGestureEvent extends Event {
  /** Cumulative pinch scale since `gesturestart`, which reports 1.0. */
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

export class InputHandler {
  private lastPointerX: number = 0;
  private lastPointerY: number = 0;

  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;

  private emojiTableOpen = false;
  /** Favorite keys pressed while the emoji table was open. */
  private emojiKeysDown = new Set<string>();

  private lastPointerDownX: number = 0;
  private lastPointerDownY: number = 0;

  private pointers: Map<number, PointerEvent> = new Map();
  private passThroughPointers: Map<number, { x: number; y: number }> =
    new Map();

  private lastPinchDistance: number = 0;

  // Scale of the in-progress Safari pinch, or null when no gesture is active.
  private lastGestureScale: number | null = null;

  private pointerDown: boolean = false;
  private lastPointerType: string | null = null;

  private alternateView = false;
  /** While its key is down: since when, and whether it is what opened it. */
  private viewKey: { since: number; opened: boolean } | null = null;

  // Warship selection box state
  private selectionBoxActive: boolean = false;
  // True while warships are selected via box (waiting for move target click)
  private multiSelectionActive: boolean = false;
  // True while any warship/boat is selected (single or multi) — right-click
  // cancels the selection instead of opening the context menu (#4692).
  private unitSelectionActive: boolean = false;

  // Touch long-press state
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressActive: boolean = false;
  private suppressNextTap: boolean = false;
  private touchPlacementDragState: "idle" | "candidate" | "active" = "idle";
  private readonly LONG_PRESS_MS = 800;

  /** Moves the camera while the keys for it are held. */
  private pan: () => void = () => {};
  /** Runs `pan` as long as a key is held. */
  private moveInterval: NodeJS.Timeout | null = null;
  /** Aborts every window/canvas listener added in
   * `initializePointerAndKeyboardEvents()`. */
  private listenerAbort: AbortController | null = null;
  private activeKeys = new Set<string>();
  private zoomKeysHeldBeforeControl = new Set<string>();
  private shiftHeld = false;
  private keybinds: Record<string, string> = {};
  private keybindAndEvent: Array<[string, KeybindEntry]> = [];
  /** SovNation: G is held down. */
  private armyHeld = false;
  /** The pointer that holds G's place, once "move the army" is armed. */
  private armyPointer: number | null = null;
  private coordinateGridEnabled = false;

  private readonly PAN_SPEED = 5;
  private readonly ZOOM_SPEED = 10;
  private readonly DRAG_THRESHOLD_PX = 10;

  private readonly userSettings: UserSettings = new UserSettings();

  constructor(
    private gameView: GameView,
    public uiState: UIState,
    private canvas: HTMLElement,
    private eventBus: EventBus,
  ) {}

  initialize() {
    this.buildKeybindTable();
    // Keybinds are editable mid-match now (the in-game settings modal has a
    // Keybinds tab), and this table is otherwise built once per game, so a
    // rebind would not take effect until the next one.
    globalThis.addEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${KEYBINDS_KEY}`,
      this.onKeybindsChanged,
    );

    // Listen for warship selection to change cursor. Held in a field so
    // destroy() can release it: the EventBus is created once per page in
    // Main.ts and handed to every joinLobby(), so a subscription left behind
    // keeps this handler -- and the GameView, uiState and overlay it closes
    // over -- alive for the rest of the session, and runs against the next
    // game's events. off() first so a second initialize() cannot double it.
    this.eventBus.off(UnitSelectionEvent, this.onUnitSelection);
    this.eventBus.on(UnitSelectionEvent, this.onUnitSelection);
    this.eventBus.off(EmojiTableVisibleEvent, this.onEmojiTableVisible);
    this.eventBus.on(EmojiTableVisibleEvent, this.onEmojiTableVisible);
    this.eventBus.off(AlternateViewEvent, this.onStudyView);
    this.eventBus.on(AlternateViewEvent, this.onStudyView);

    this.initializePointerAndKeyboardEvents();
  }

  /** A button may open or close it too. */
  private onStudyView = (e: AlternateViewEvent) => {
    this.alternateView = e.alternateView;
  };

  private showStudyView(shown: boolean): void {
    if (shown === this.alternateView) return;
    this.eventBus.emit(new AlternateViewEvent(shown));
  }

  private onEmojiTableVisible = (e: EmojiTableVisibleEvent) => {
    this.emojiTableOpen = e.visible;
    this.emojiKeysDown.clear();
    if (e.visible) {
      // Stop panning/zooming with a favorite key held from before the table
      // opened; the table owns those keys now.
      for (const code of this.activeKeys) {
        if (favoriteSlotForKey(this.unmodifiedKey(code)) !== null) {
          this.activeKeys.delete(code);
        }
      }
    }
  };

  private unmodifiedKey(code: string) {
    return {
      code,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
    };
  }

  private onUnitSelection = (e: UnitSelectionEvent) => {
    this.unitSelectionActive =
      e.isSelected && (e.unit !== null || (e.units ?? []).length > 0);
    if (e.isSelected && (e.units ?? []).length > 0) {
      // Multi-selection active
      this.multiSelectionActive = true;
      this.canvas.style.cursor = "crosshair";
    } else if (e.isSelected) {
      // Single warship selected — cursor crosshair, but not multi
      this.multiSelectionActive = false;
      this.canvas.style.cursor = "crosshair";
    } else {
      // Deselected
      this.multiSelectionActive = false;
      if (!this.selectionBoxActive) {
        this.canvas.style.cursor = "";
      }
    }
  };

  private onKeybindsChanged = () => {
    this.buildKeybindTable();
  };

  /**
   * Drops every piece of in-flight pointer/drag/long-press state. Shared by
   * the blur handler, the re-initialize guard and destroy(): each has to leave
   * the handler with nothing latched, or a pointer that was physically down
   * stays recorded as down while `pointers` is empty, and the next ordinary
   * move is treated as a drag from a stale origin. Deliberately emits
   * nothing -- blur re-emits the events it owes around this call.
   */
  private resetPointerState() {
    this.pointerDown = false;
    this.pointers.clear();
    this.passThroughPointers.clear();
    this.lastGestureScale = null;
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    this.longPressActive = false;
    this.suppressNextTap = false;
    this.touchPlacementDragState = "idle";
    this.selectionBoxActive = false;
    this.multiSelectionActive = false;
  }

  /**
   * In a few edge cases a modifier's keyup event fails to fire, so this ensures
   * the modifier states are kept in sync.
   * See https://github.com/openfrontio/OpenFrontIO/issues/6122
   */
  private clearReleasedModifiers(e: MouseEvent | KeyboardEvent) {
    if (!e.metaKey) this.releaseKeys(["MetaLeft", "MetaRight"]);
    if (!e.ctrlKey) this.releaseKeys(["ControlLeft", "ControlRight"]);
    if (!e.altKey) this.releaseKeys(["AltLeft"]);
    if (!e.altKey && !e.getModifierState?.("AltGraph")) {
      this.releaseKeys(["AltRight"]);
    }
    if (!e.shiftKey) {
      this.releaseKeys(["ShiftLeft", "ShiftRight"]);
      this.shiftHeld = false;
      if (this.parseKeybind(this.keybinds.preventStacking).shift) {
        this.uiState.preventStacking = false;
      }
    }

    const crosshairInUse =
      this.activeKeys.has(this.keybinds.boxSelectWarships) ||
      this.selectionBoxActive ||
      this.unitSelectionActive ||
      this.multiSelectionActive ||
      this.longPressActive;
    if (!crosshairInUse) this.canvas.style.cursor = "";
  }

  private releaseKeys(codes: string[]) {
    for (const code of codes) this.activeKeys.delete(code);
  }

  /** Re-read the player's keybinds and rebuild the key dispatch table. */
  private buildKeybindTable() {
    this.uiState.preventStacking = false;
    this.keybinds = this.userSettings.keybinds(Platform.isMac);
    this.keybindAndEvent = [];

    this.addKeybindAndEvent(this.keybinds.boatAttack, () => {
      this.eventBus.emit(new DoBoatAttackEvent());
    });
    // G is held, not tapped: see the keydown and keyup listeners.
    this.addKeybindAndEvent(this.keybinds.spreadArmy, () => {
      this.eventBus.emit(new SpreadArmyEvent());
    });
    this.addKeybindAndEvent(this.keybinds.operations, () => {
      if (this.gameView.inSpawnPhase()) return;
      this.eventBus.emit(new ToggleOperationsEvent());
    });
    this.addKeybindAndEvent(this.keybinds.retaliateAttack, () => {
      this.eventBus.emit(new DoRetaliateAttackEvent());
    });
    this.addKeybindAndEvent(this.keybinds.centerCamera, () => {
      this.eventBus.emit(new CenterCameraEvent());
    });
    this.addKeybindAndEvent(this.keybinds.selectAllWarships, () => {
      this.eventBus.emit(new SelectAllWarshipsEvent());
    });
    this.addKeybindAndEvent(this.keybinds.requestAlliance, () => {
      this.eventBus.emit(new DoRequestAllianceEvent());
    });
    this.addKeybindAndEvent(this.keybinds.breakAlliance, () => {
      this.eventBus.emit(new DoBreakAllianceEvent());
    });
    this.addKeybindAndEvent(this.keybinds.targetPlayer, () => {
      this.eventBus.emit(new DoTargetPlayerEvent());
    });
    this.addKeybindAndEvent(this.keybinds.donateTroops, () => {
      if (this.lastMouseX === null || this.lastMouseY === null) return;
      this.eventBus.emit(
        new DoDonateTroopsEvent(this.lastMouseX, this.lastMouseY),
      );
    });
    this.addKeybindAndEvent(this.keybinds.donateGold, () => {
      if (this.lastMouseX === null || this.lastMouseY === null) return;
      this.eventBus.emit(
        new DoDonateGoldEvent(this.lastMouseX, this.lastMouseY),
      );
    });
    // Shares R with reset graphics, which needs its modifier held, so quick
    // chat only takes the key on its own.
    this.addKeybindAndEvent(
      this.keybinds.quickChat,
      () => {
        this.eventBus.emit(
          new ShowChatMenuEvent(this.lastMouseX ?? 0, this.lastMouseY ?? 0),
        );
      },
      (e: KeyboardEvent) =>
        !e.altKey && !e.ctrlKey && !e.metaKey && !this.resetGfxModifierHeld(e),
    );
    this.addKeybindAndEvent(
      this.keybinds.playerPanel,
      () => {
        this.eventBus.emit(
          new ShowPlayerPanelEvent(this.lastMouseX, this.lastMouseY),
        );
      },
      (e: KeyboardEvent) => !e.altKey && !e.ctrlKey && !e.metaKey,
    );
    this.addKeybindAndEvent(
      this.keybinds.pauseGame,
      () => {
        this.eventBus.emit(new TogglePauseIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(
      this.keybinds.gameSpeedUp,
      () => {
        this.eventBus.emit(new GameSpeedUpIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(
      this.keybinds.gameSpeedDown,
      () => {
        this.eventBus.emit(new GameSpeedDownIntentEvent());
      },
      (e: KeyboardEvent) => !e.repeat,
    );
    this.addKeybindAndEvent(this.keybinds.attackRatioDown, () => {
      const increment = this.userSettings.attackRatioIncrement();
      this.eventBus.emit(new AttackRatioEvent(-increment));
    });
    this.addKeybindAndEvent(this.keybinds.attackRatioUp, () => {
      const increment = this.userSettings.attackRatioIncrement();
      this.eventBus.emit(new AttackRatioEvent(increment));
    });
    this.addKeybindAndEvent(this.keybinds.swapDirection, () => {
      const nextDirection = !this.uiState.rocketDirectionUp;
      playCue("ui/tick");
      this.eventBus.emit(new SwapRocketDirectionEvent(nextDirection));
    });
    this.addKeybindAndEvent(this.keybinds.showStats, () => {
      const on = !this.userSettings.showStats();
      playCue(on ? "ui/on" : "ui/off");
      this.userSettings.setShowStats(on);
    });
    this.addKeybindAndEvent(this.keybinds.toggleView, (e) => {
      // A short press leaves the study view open until the next one, a long
      // one shows it for as long as it lasts.
      const key = this.viewKey;
      this.viewKey = null;
      if (key === null) return;
      // When the finger did it, not when we hear of it: on a slow computer a
      // whole image is drawn between the two.
      const short = e.timeStamp - key.since < SHORT_PRESS_MS;
      if (!key.opened || !short) this.showStudyView(false);
    });
    const resetKey = this.keybinds.resetGfx ?? "KeyR";
    const ignoreShift =
      this.keybinds.altKey === "ShiftLeft" ||
      this.keybinds.altKey === "ShiftRight";
    this.addKeybindAndEvent(
      resetKey,
      () => {
        this.eventBus.emit(new RefreshGraphicsEvent());
      },
      (e: KeyboardEvent) => this.resetGfxModifierHeld(e),
      { ignoreShift },
    );

    let buildKeybinds: string[] = [
      "buildCity",
      "buildFactory",
      "buildPort",
      "buildDefensePost",
      "buildMissileSilo",
      "buildSamLauncher",
      "buildAtomBomb",
      "buildHydrogenBomb",
      "buildWarship",
      "buildMIRV",
    ];
    buildKeybinds = buildKeybinds.map((i: string): string => {
      return this.keybinds[i];
    });
    buildKeybinds.push(
      ...[
        "Numpad0",
        "Numpad1",
        "Numpad2",
        "Numpad3",
        "Numpad4",
        "Numpad5",
        "Numpad6",
        "Numpad7",
        "Numpad8",
        "Numpad9",
        "Digit0",
        "Digit1",
        "Digit2",
        "Digit3",
        "Digit4",
        "Digit5",
        "Digit6",
        "Digit7",
        "Digit8",
        "Digit9",
      ],
    );
    buildKeybinds.push(
      ...buildKeybinds.map((t) => {
        return "Shift+" + t;
      }),
    );
    buildKeybinds = [...new Set(buildKeybinds)].filter((v): v is string =>
      Boolean(v),
    );
    for (const i of buildKeybinds) {
      this.addKeybindAndEvent(
        i,
        (e: KeyboardEvent) => {
          // SovNation: the digits drive the build bar's categories.
          const digit = digitOfCode(e.code);
          if (digit !== null && !e.shiftKey) {
            this.onBuildDigit(digit);
            return;
          }
          const matchedBuild = this.resolveBuildKeybind(e.code, e.shiftKey);

          if (matchedBuild !== null) {
            this.setGhostStructure(matchedBuild);
          }
        },
        () => this.canUseBuildKeybinds(),
        (e: KeyboardEvent) =>
          (digitOfCode(e.code) !== null && !e.shiftKey) ||
          this.resolveBuildKeybind(e.code, e.shiftKey) !== null,
      );
    }
  }

  private initializePointerAndKeyboardEvents() {
    // A second initialize() would otherwise orphan the first listener set and
    // interval: nothing else holds the old controller, so they could never be
    // removed. Production only initializes once, but this keeps that from
    // being load-bearing.
    this.listenerAbort?.abort();
    this.stopPanning();
    this.resetPointerState();
    this.listenerAbort = new AbortController();
    const { signal } = this.listenerAbort;
    this.canvas.addEventListener("pointerdown", (e) => this.onPointerDown(e), {
      signal,
    });
    window.addEventListener("pointerdown", this.onPassThroughPointerDown, {
      signal,
    });
    window.addEventListener("pointerup", (e) => this.onPointerUp(e), {
      signal,
    });
    window.addEventListener("pointercancel", this.onPointerCancel, {
      signal,
    });
    // The map handles taps through pointer events. Cancel the native touch
    // action on the map so Safari can't turn rapid taps into page zoom (#6597).
    this.canvas.addEventListener("touchend", (e) => e.preventDefault(), {
      passive: false,
      signal,
    });
    this.canvas.addEventListener(
      "wheel",
      (e) => {
        this.onScroll(e);
        e.preventDefault();
      },
      { passive: false, signal },
    );
    // Safari trackpad pinch, which fires no ctrl+wheel event.
    this.canvas.addEventListener(
      "gesturestart",
      (e) => {
        e.preventDefault();
        this.lastGestureScale = (e as WebKitGestureEvent).scale;
      },
      { passive: false, signal },
    );
    this.canvas.addEventListener(
      "gesturechange",
      (e) => {
        e.preventDefault();
        this.onGestureChange(e as WebKitGestureEvent);
      },
      { passive: false, signal },
    );
    this.canvas.addEventListener(
      "gestureend",
      (e) => {
        e.preventDefault();
        this.lastGestureScale = null;
      },
      { passive: false, signal },
    );
    window.addEventListener("pointermove", this.onPointerMove.bind(this), {
      signal,
    });
    this.canvas.addEventListener("contextmenu", (e) => this.onContextMenu(e), {
      signal,
    });
    window.addEventListener(
      "mousemove",
      (e) => {
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      },
      { signal },
    );
    // Clear all tracked keys when the window loses focus so keys that had
    // their keyup swallowed by the browser (e.g. cmd+zoom) don't stay stuck.
    // Also release the hold-to-view state and any active pointer/drag state
    // so the alternate view and drags aren't left latched when focus returns.
    window.addEventListener(
      "blur",
      () => {
        this.activeKeys.clear();
        this.uiState.preventStacking = false;
        this.letArmyGo();
        this.zoomKeysHeldBeforeControl.clear();
        this.shiftHeld = false;
        if (this.viewKey?.opened === true) this.showStudyView(false);
        this.viewKey = null;
        const hadSelection =
          this.selectionBoxActive || this.multiSelectionActive;
        this.resetPointerState();
        if (hadSelection) {
          this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
        }
        this.canvas.style.cursor = "";
      },
      { signal },
    );
    this.pointers.clear();

    this.pan = () => {
      // Nothing held: no use in waking up hundreds of times a second.
      if (this.activeKeys.size === 0) {
        this.stopPanning();
        return;
      }
      let deltaX = 0;
      let deltaY = 0;

      // Skip movement if selection box drag is active or a non-Shift warship selector is held
      if (
        this.selectionBoxActive ||
        (this.keybinds.boxSelectWarships !== "ShiftLeft" &&
          this.keybinds.boxSelectWarships !== "ShiftRight" &&
          this.activeKeys.has(this.keybinds.boxSelectWarships))
      ) {
        return;
      }

      if (
        this.isContinuousActionActive(this.keybinds.moveUp) ||
        this.isContinuousActionActive(this.keybinds.moveUpArrow)
      )
        deltaY += this.PAN_SPEED;
      if (
        this.isContinuousActionActive(this.keybinds.moveDown) ||
        this.isContinuousActionActive(this.keybinds.moveDownArrow)
      )
        deltaY -= this.PAN_SPEED;
      if (
        this.isContinuousActionActive(this.keybinds.moveLeft) ||
        this.isContinuousActionActive(this.keybinds.moveLeftArrow)
      )
        deltaX += this.PAN_SPEED;
      if (
        this.isContinuousActionActive(this.keybinds.moveRight) ||
        this.isContinuousActionActive(this.keybinds.moveRightArrow)
      )
        deltaX -= this.PAN_SPEED;

      if (deltaX || deltaY) {
        this.eventBus.emit(new DragEvent(deltaX, deltaY));
      }

      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;

      if (
        this.isContinuousActionActive(this.keybinds.zoomOut) ||
        this.isContinuousActionActive(this.keybinds.zoomOutMinus) ||
        this.isContinuousActionActive(this.keybinds.zoomOutNumpad)
      ) {
        this.eventBus.emit(new ZoomEvent(cx, cy, this.ZOOM_SPEED));
      }
      if (
        this.isContinuousActionActive(this.keybinds.zoomIn) ||
        this.isContinuousActionActive(this.keybinds.zoomInEqual) ||
        this.isContinuousActionActive(this.keybinds.zoomInNumpad)
      ) {
        this.eventBus.emit(new ZoomEvent(cx, cy, -this.ZOOM_SPEED));
      }
    };

    window.addEventListener(
      "keydown",
      (e) => {
        this.clearReleasedModifiers(e);
        const isTextInput = this.isTextInputTarget(e.target);
        if (isTextInput && e.code !== "Escape") {
          return;
        }

        // The emoji menu key works on keydown, unlike most keybinds, so a
        // favorite key typed right after it (before it is released) already
        // goes to the table instead of panning the map. Pressed again, it
        // closes the table, like Escape.
        if (this.keybindMatchesEvent(e, this.keybinds.emojiMenu) && !e.repeat) {
          e.preventDefault();
          if (this.emojiTableOpen) {
            this.eventBus.emit(new CloseViewEvent());
          } else {
            this.eventBus.emit(
              new ShowEmojiMenuEvent(
                this.lastMouseX ?? 0,
                this.lastMouseY ?? 0,
              ),
            );
          }
          return;
        }

        // Favorite keys are handled on keyup; keep them away from the game's
        // keybinds (and from activeKeys) while the table is open.
        if (this.emojiTableOpen && favoriteSlotForKey(e) !== null) {
          e.preventDefault();
          this.emojiKeysDown.add(e.code);
          return;
        }
        // for hotkey usage, mostly an issue on Firefox.
        // we specifically prevent the Left Alt key to avoid browser menu triggers,
        // but allow Right Alt (often AltGr) to preserve international character input.
        if (e.code === "AltLeft") {
          e.preventDefault();
        }

        if (this.keybindMatchesEvent(e, this.keybinds.preventStacking)) {
          if (!this.uiState.preventStacking) playCue("ui/tick");
          this.uiState.preventStacking = true;
        }
        // SovNation G: the army follows the cursor while the key is held.
        if (
          this.keybindMatchesEvent(e, this.keybinds.groundAttack) &&
          !e.repeat &&
          !this.armyHeld
        ) {
          this.armyHeld = true;
          this.eventBus.emit(new ArmyHoldEvent(true));
        }
        if (this.keybindMatchesEvent(e, this.keybinds.toggleView)) {
          e.preventDefault();
          if (this.viewKey === null && !e.repeat) {
            const opened = !this.alternateView;
            this.viewKey = { since: e.timeStamp, opened };
            this.showStudyView(true);
          }
        }

        if (
          this.keybindMatchesEvent(e, this.keybinds.coordinateGrid) &&
          !e.repeat
        ) {
          e.preventDefault();
          this.coordinateGridEnabled = !this.coordinateGridEnabled;
          this.eventBus.emit(
            new ToggleCoordinateGridEvent(this.coordinateGridEnabled),
          );
        }

        if (e.code === "Escape") {
          e.preventDefault();
          // G held: Escape calls the troops off, and nothing else.
          if (this.letArmyGo(true)) return;
          let closedUI = false;

          // One Escape puts everything down: the unit in hand, an armed
          // order and the open build list.
          if (this.putToolsDown()) closedUI = true;

          if (this.selectionBoxActive) {
            this.selectionBoxActive = false;
            this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
            closedUI = true;
          }

          if (!closedUI && this.alternateView && this.viewKey === null) {
            this.showStudyView(false);
            closedUI = true;
          }

          this.eventBus.emit(new CloseViewEvent());

          if (
            !closedUI &&
            (this.unitSelectionActive || this.multiSelectionActive)
          ) {
            this.eventBus.emit(new UnitSelectionEvent(null, false));
          }
        }

        if (
          (e.code === "Enter" || e.code === "NumpadEnter") &&
          this.uiState.ghostStructure !== null
        ) {
          e.preventDefault();
          this.eventBus.emit(new ConfirmGhostStructureEvent());
        }

        // Don't track zoom keys when a meta/ctrl modifier is held — that means
        // the browser is handling its own zoom (cmd+/cmd-) and the keyup will
        // never fire, which would leave the key stuck in activeKeys forever.
        // Also covers numpad zoom shortcuts (Ctrl+NumpadAdd/NumpadSubtract).
        const isBrowserZoomCombo =
          (e.metaKey || e.ctrlKey) &&
          (e.code === "Minus" ||
            e.code === "Equal" ||
            e.code === "NumpadAdd" ||
            e.code === "NumpadSubtract");

        if (
          (e.code === "ControlLeft" || e.code === "ControlRight") &&
          !this.activeKeys.has("ControlLeft") &&
          !this.activeKeys.has("ControlRight")
        ) {
          const zoomCodes = this.getZoomPhysicalCodes();
          this.zoomKeysHeldBeforeControl = new Set(
            zoomCodes.filter((code) => this.activeKeys.has(code)),
          );
        }

        const continuousBindings = this.getContinuousBindings();

        const isConfiguredKeybind =
          Object.values(this.keybinds).some((k) =>
            this.keybindMatchesEvent(e, k),
          ) ||
          this.keybindAndEvent.some(([k, entry]) =>
            this.keybindMatchesEvent(e, k, entry.ignoreShift),
          ) ||
          continuousBindings.some((k) => this.keybindMatchesEvent(e, k));

        const isDevToolsCombo =
          (e.metaKey || e.ctrlKey) && e.altKey && e.code === "KeyI";

        if (isConfiguredKeybind && !isBrowserZoomCombo && !isDevToolsCombo) {
          e.preventDefault();
        }

        this.shiftHeld = e.shiftKey;

        const continuousPhysicalCodes = continuousBindings.map(
          (k) => this.parseKeybind(k).code,
        );

        if (
          !isBrowserZoomCombo &&
          (continuousPhysicalCodes.includes(e.code) ||
            [
              "ShiftLeft",
              "ShiftRight",
              "ControlLeft",
              "ControlRight",
              "AltLeft",
              "AltRight",
              "MetaLeft",
              "MetaRight",
              this.keybinds.boxSelectWarships,
              this.keybinds.emojiMenuModifier,
              this.keybinds.buildMenuModifier,
              this.keybinds.buildScrollModifier,
              this.keybinds.altKey,
            ].includes(e.code))
        ) {
          this.activeKeys.add(e.code);
          this.moveInterval ??= setInterval(this.pan, 1);
        }

        // warship box selection mode.
        // If a ghost structure is active, discard it first.
        if (e.code === this.keybinds.boxSelectWarships) {
          if (this.uiState.ghostStructure !== null) {
            this.setGhostStructure(null);
          }
          this.canvas.style.cursor = "crosshair";
        }
      },
      { signal },
    );
    window.addEventListener(
      "keyup",
      (e) => {
        if (
          this.armyHeld &&
          e.code === this.parseKeybind(this.keybinds.groundAttack).code
        ) {
          this.letArmyGo();
        }
        const hold = this.parseKeybind(this.keybinds.preventStacking);
        // macOS can swallow H's keyup while Cmd is held. Reset on Cmd release
        // before the text-input guard as focus may have moved into a menu.
        if (
          e.code === hold.code ||
          (hold.shift && !e.shiftKey) ||
          e.code === "MetaLeft" ||
          e.code === "MetaRight"
        ) {
          this.uiState.preventStacking = false;
        }
        const isTextInput = this.isTextInputTarget(e.target);
        if (isTextInput && !this.activeKeys.has(e.code)) {
          return;
        }
        // for hotkey usage, mostly an issue on Firefox.
        // we specifically prevent the Left Alt key to avoid browser menu triggers,
        // but allow Right Alt (often AltGr) to preserve international character input.
        if (e.code === "AltLeft") {
          e.preventDefault();
        }

        this.shiftHeld = e.shiftKey;

        // When meta (Cmd on macOS) is released, any keys released while Cmd was
        // held will have had their keyup swallowed by the browser (e.g. Cmd+Plus
        // for browser zoom, or releasing a zoom key while Cmd was held). Clear all
        // zoom keys to prevent them staying stuck in activeKeys forever.
        if (e.code === "MetaLeft" || e.code === "MetaRight") {
          const otherMetaHeld =
            (e.code === "MetaLeft" && this.activeKeys.has("MetaRight")) ||
            (e.code === "MetaRight" && this.activeKeys.has("MetaLeft"));
          if (!otherMetaHeld) {
            for (const code of this.getZoomPhysicalCodes()) {
              this.activeKeys.delete(code);
            }
          }
        }

        // When Control is released, clear zoom keys that were pressed after
        // Control was held (e.g. Ctrl+Plus for browser zoom), but preserve keys
        // that were already held before Control was pressed.
        if (e.code === "ControlLeft" || e.code === "ControlRight") {
          const otherCtrlHeld =
            (e.code === "ControlLeft" && this.activeKeys.has("ControlRight")) ||
            (e.code === "ControlRight" && this.activeKeys.has("ControlLeft"));
          if (!otherCtrlHeld) {
            for (const code of this.getZoomPhysicalCodes()) {
              if (!this.zoomKeysHeldBeforeControl.has(code)) {
                this.activeKeys.delete(code);
              }
            }
            this.zoomKeysHeldBeforeControl.clear();
          }
        }

        if (this.emojiTableOpen) {
          const slot = favoriteSlotForKey(e);
          if (slot !== null) {
            e.preventDefault();
            this.zoomKeysHeldBeforeControl.delete(e.code);
            this.activeKeys.delete(e.code);
            // Only a press made while the table was open sends; releasing a
            // key held from before (say, to pan) doesn't.
            if (this.emojiKeysDown.delete(e.code)) {
              this.eventBus.emit(new EmojiKeyEvent(slot));
            }
            return;
          }
        }

        outerLoop: for (const item of this.keybindAndEvent) {
          if (this.keybindMatchesEvent(e, item[0], item[1].ignoreShift)) {
            for (const i of item[1].conditions) {
              if (!i(e)) {
                continue outerLoop;
              }
            }
            e.preventDefault();
            item[1].handler(e);
          }
        }
        this.zoomKeysHeldBeforeControl.delete(e.code);
        this.activeKeys.delete(e.code);

        // Reset crosshair when Shift is released (unless selection box or multi-selection still active)
        if (
          e.code === this.keybinds.boxSelectWarships &&
          !this.selectionBoxActive &&
          !this.multiSelectionActive
        ) {
          this.canvas.style.cursor = "";
        }
      },
      { signal },
    );
  }

  private onPointerDown(event: PointerEvent) {
    this.lastPointerType = event.pointerType;
    this.clearReleasedModifiers(event);
    if (event.button === 1) {
      event.preventDefault();
      this.eventBus.emit(new AutoUpgradeEvent(event.clientX, event.clientY));
      return;
    }

    if (event.button > 0) {
      return;
    }

    // "Move the army" armed: the press on the map holds as key G does.
    if (
      this.uiState.marchArmed &&
      !this.armyHeld &&
      this.pointers.size === 0 &&
      !this.gameView.inSpawnPhase()
    ) {
      event.preventDefault();
      this.uiState.marchArmed = false;
      this.eventBus.emit(new BuildBarChangedEvent());
      this.eventBus.emit(new MouseMoveEvent(event.clientX, event.clientY));
      this.armyPointer = event.pointerId;
      this.armyHeld = true;
      this.eventBus.emit(new ArmyHoldEvent(true));
      return;
    }

    this.pointerDown = true;
    this.pointers.set(event.pointerId, event);

    if (this.pointers.size === 1) {
      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;

      this.lastPointerDownX = event.clientX;
      this.lastPointerDownY = event.clientY;

      // A new gesture starts clean: a tap suppression from an earlier
      // gesture (eg. a pinch) must not swallow this one's tap.
      this.suppressNextTap = false;

      this.eventBus.emit(new MouseDownEvent(event.clientX, event.clientY));

      this.touchPlacementDragState = "idle";
      if (
        event.pointerType === "touch" &&
        this.uiState.ghostStructure !== null
      ) {
        const dragStart = new TouchGhostPlacementDragStartEvent(
          event.clientX,
          event.clientY,
        );
        this.eventBus.emit(dragStart);
        if (dragStart.handled) {
          this.touchPlacementDragState = "candidate";
        }
      }

      // Start long-press timer for touch devices
      if (
        event.pointerType === "touch" &&
        this.uiState.ghostStructure === null
      ) {
        this.longPressActive = false;
        if (this.longPressTimer !== null) {
          clearTimeout(this.longPressTimer);
          this.longPressTimer = null;
        }
        this.longPressTimer = setTimeout(() => {
          this.longPressTimer = null;
          this.longPressActive = true;
          this.canvas.style.cursor = "crosshair";
          this.eventBus.emit(
            new TouchLongPressStartEvent(
              this.lastPointerDownX,
              this.lastPointerDownY,
            ),
          );
        }, this.LONG_PRESS_MS);
      }
    } else if (this.pointers.size === 2) {
      // Second finger down — cancel any pending long-press to avoid
      // triggering selection mode mid-pinch
      if (this.longPressTimer !== null) {
        clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
      }
      if (this.longPressActive) {
        this.longPressActive = false;
        this.canvas.style.cursor = "";
      }
      this.touchPlacementDragState = "idle";
      // The drag is over, but the finger that started it must not read as a
      // tap: releasing it would confirm the build preview it was dragging.
      this.suppressNextTap = true;
      this.lastPinchDistance = this.getPinchDistance();
    }
  }

  private isGameInputPassThrough(event: PointerEvent): boolean {
    return (
      event
        .composedPath?.()
        .some(
          (target) =>
            target instanceof HTMLElement &&
            target.hasAttribute("data-game-input-pass-through"),
        ) ?? false
    );
  }

  private onPassThroughPointerDown = (event: PointerEvent): void => {
    if (this.isGameInputPassThrough(event)) {
      if (event.button === 0) {
        this.passThroughPointers.set(event.pointerId, {
          x: event.clientX,
          y: event.clientY,
        });
      }
      this.onPointerDown(event);
    }
  };

  private cancelPassThroughDrag(pointerId: number): void {
    this.passThroughPointers.delete(pointerId);
    const wasPrimaryPointer = this.pointers.keys().next().value === pointerId;
    if (!this.pointers.delete(pointerId)) return;

    this.pointerDown = this.pointers.size > 0;
    if (this.pointerDown) {
      if (wasPrimaryPointer) {
        const nextPointer = this.pointers.values().next().value;
        if (nextPointer) {
          this.lastPointerX = nextPointer.clientX;
          this.lastPointerY = nextPointer.clientY;
          this.lastPointerDownX = nextPointer.clientX;
          this.lastPointerDownY = nextPointer.clientY;
        }
      }
      this.lastPinchDistance =
        this.pointers.size >= 2 ? this.getPinchDistance() : 0;
      return;
    }

    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    if (this.longPressActive) {
      this.canvas.style.cursor = "";
    }
    this.longPressActive = false;
    this.suppressNextTap = false;
  }

  private onPointerCancel = (event: PointerEvent): void => {
    if (this.passThroughPointers.has(event.pointerId)) {
      this.cancelPassThroughDrag(event.pointerId);
      return;
    }
    this.onPointerUp(event);
  };

  /** G (or the press that stands for it) let go. False if it wasn't held. */
  private letArmyGo(cancelled = false): boolean {
    if (!this.armyHeld) return false;
    this.armyHeld = false;
    this.armyPointer = null;
    this.eventBus.emit(new ArmyHoldEvent(false, cancelled));
    return true;
  }

  onPointerUp(event: PointerEvent) {
    if (event.pointerId === this.armyPointer) {
      this.letArmyGo(event.type === "pointercancel");
      return;
    }
    if (event.button === 1) {
      event.preventDefault();
      return;
    }

    if (event.button > 0) {
      return;
    }
    if (
      this.passThroughPointers.has(event.pointerId) &&
      this.pointers.size > 1
    ) {
      this.cancelPassThroughDrag(event.pointerId);
      return;
    }
    this.passThroughPointers.delete(event.pointerId);
    // The release listener is global so map drags can end over the HUD. A HUD
    // click has no matching map pointerdown and must not reuse stale map state.
    if (!this.pointerDown || !this.pointers.has(event.pointerId)) {
      return;
    }
    this.pointerDown = false;
    this.pointers.clear();

    // Clean up long-press state
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
    const wasLongPress = this.longPressActive;
    this.longPressActive = false;
    const wasTouchPlacementDrag = this.touchPlacementDragState === "active";
    this.touchPlacementDragState = "idle";
    if (wasTouchPlacementDrag) {
      if (event.type === "pointerup") {
        this.eventBus.emit(
          new TouchGhostPlacementMoveEvent(event.clientX, event.clientY),
        );
      } else {
        this.suppressNextTap = false;
      }
      event.preventDefault();
      return;
    }
    if (event.type === "pointercancel") {
      this.suppressNextTap = false;
      this.canvas.style.cursor = "";
      if (this.selectionBoxActive) {
        this.selectionBoxActive = false;
        this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
      }
      event.preventDefault();
      return;
    }
    if (wasLongPress) {
      this.canvas.style.cursor = "";
      // If long-press fired but no drag happened (selectionBoxActive is false),
      // suppress the tap so we don't emit a spurious TouchEvent
      if (!this.selectionBoxActive) {
        this.suppressNextTap = true;
      }
    }

    // Complete selection box if it was active
    if (this.selectionBoxActive) {
      this.selectionBoxActive = false;
      const dist =
        Math.abs(event.clientX - this.lastPointerDownX) +
        Math.abs(event.clientY - this.lastPointerDownY);
      if (dist >= this.DRAG_THRESHOLD_PX) {
        this.eventBus.emit(
          new WarshipSelectionBoxCompleteEvent(
            this.lastPointerDownX,
            this.lastPointerDownY,
            event.clientX,
            event.clientY,
          ),
        );
        this.clearReleasedModifiers(event);
        return;
      } else {
        this.eventBus.emit(new WarshipSelectionBoxCancelEvent());
      }
    }
    this.clearReleasedModifiers(event);

    // SovNation: the solo test panel's tool takes the clicks; a drag still
    // moves the map.
    const tool = this.uiState.mapTool ?? null;
    if (tool !== null) {
      this.suppressNextTap = false;
      const moved =
        Math.abs(event.x - this.lastPointerDownX) +
        Math.abs(event.y - this.lastPointerDownY);
      if (moved < this.DRAG_THRESHOLD_PX) tool.click(event.x, event.y);
      return;
    }

    // macOS treats Ctrl+Left as secondary-click (context menu). Skip the
    // primary-click path so we don't also fire an attack (#4918), and do it
    // before modifier menus: if buildMenuModifier is rebound to ControlLeft,
    // we'd otherwise emit ShowBuildMenuEvent and still get ContextMenuEvent.
    // Mac-only: on Win/Linux event.ctrlKey is also true for Right Ctrl, which
    // is not the default build-menu bind and must still attack. Spawn-phase
    // Ctrl+click still needs MouseUpEvent — contextmenu is ignored then.
    if (Platform.isMac && event.ctrlKey && !this.gameView.inSpawnPhase()) {
      this.suppressNextTap = false;
      return;
    }

    // Modifier menus: on Win/Linux Ctrl is the default build-menu key, so a
    // ctrl+left must still reach ShowBuildMenuEvent (Mac already returned).
    if (this.activeKeys.has(this.keybinds.buildMenuModifier)) {
      this.suppressNextTap = false;
      this.eventBus.emit(new ShowBuildMenuEvent(event.clientX, event.clientY));
      return;
    }
    if (this.activeKeys.has(this.keybinds.emojiMenuModifier)) {
      this.suppressNextTap = false;
      this.eventBus.emit(new ShowEmojiMenuEvent(event.clientX, event.clientY));
      return;
    }

    const dist =
      Math.abs(event.x - this.lastPointerDownX) +
      Math.abs(event.y - this.lastPointerDownY);
    if (dist < this.DRAG_THRESHOLD_PX) {
      if (event.pointerType === "touch") {
        if (this.suppressNextTap) {
          this.suppressNextTap = false;
          event.preventDefault();
          return;
        }
        if (this.uiState.ghostStructure !== null) {
          this.eventBus.emit(new TouchGhostPlacementEvent(event.x, event.y));
        } else {
          this.eventBus.emit(new TouchEvent(event.x, event.y));
        }
        event.preventDefault();
        return;
      }

      if (
        !this.userSettings.leftClickOpensMenu() ||
        event.shiftKey ||
        this.gameView.inSpawnPhase() || // No Radial Menu during spawn phase, only spawn point selection
        this.uiState.ghostStructure !== null || // Block radial menu on left click if building
        armedOrder(this.uiState) !== null || // The click places the order
        this.gameView.config().gameConfig().tutorial === true // The tutorial teaches the click that attacks
      ) {
        this.eventBus.emit(new MouseUpEvent(event.x, event.y));
      } else {
        this.eventBus.emit(new ContextMenuEvent(event.clientX, event.clientY));
      }
      return;
    }

    // The gesture ended as a drag, so it was never a tap. Drop any tap
    // suppression it left behind instead of letting it swallow the next
    // gesture's tap.
    this.suppressNextTap = false;
  }

  private onScroll(event: WheelEvent) {
    const scrollValue = event.deltaY === 0 ? event.deltaX : event.deltaY;
    // The hardcoded shift scroll attack ratio changing takes priority.
    if (event.shiftKey) {
      const increment = this.userSettings.attackRatioIncrement();
      const ratio = scrollValue > 0 ? -increment : increment;
      this.eventBus.emit(new AttackRatioEvent(ratio));
      return;
    }

    if (this.activeKeys.has(this.keybinds.buildScrollModifier)) {
      if (Math.abs(scrollValue) > 2) {
        this.setGhostStructure(
          this.uiState.ghostStructure,
          scrollValue > 0 ? "decrease" : "increase",
        );
      }
      // Prevent zooming if the build scroll modifier is active.
      return;
    }

    // Any alt also blocks zooming, to match behavior of Ctrl / Shift
    if (event.altKey) {
      return;
    }

    const realCtrl =
      this.activeKeys.has("ControlLeft") || this.activeKeys.has("ControlRight");
    if (event.ctrlKey) {
      if (!realCtrl) {
        // Pinch-to-zoom gesture (trackpad): small deltas, amplify.
        // Ignore large deltas — those are browser zoom shortcuts (cmd+/cmd-)
        // which fire synthetic wheel events we don't want to handle.
        if (Math.abs(event.deltaY) <= 10) {
          this.eventBus.emit(
            new ZoomEvent(event.x, event.y, event.deltaY * 10),
          );
        }
      }
      // Always return when ctrlKey is set — whether it's a real ctrl scroll,
      // a pinch gesture, or a browser zoom event, none should reach the
      // regular scroll path below.
      return;
    }
    // Regular scroll wheel: ignore tiny residual momentum events that macOS
    // keeps sending after a gesture ends (especially after browser zoom changes
    // devicePixelRatio, which can cause these to accumulate into runaway zoom).
    if (Math.abs(event.deltaY) < 2) return;
    this.eventBus.emit(new ZoomEvent(event.x, event.y, event.deltaY));
  }

  /**
   * `scale` is cumulative since gesturestart, so the per-event ratio is
   * `scale / lastGestureScale`. onZoom divides by `1 + delta / DIVISOR`, so
   * inverting that gives the delta reproducing the pinch ratio exactly.
   */
  private onGestureChange(event: WebKitGestureEvent) {
    if (this.lastGestureScale === null) return;

    const ratio = event.scale / this.lastGestureScale;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    // Advance the scale before the pointer guard: if a pointer lifts mid-gesture,
    // the next event must measure from here, not re-apply zoom from gesturestart.
    this.lastGestureScale = event.scale;

    // iOS sends these alongside pointer events, which onPointerMove already
    // zooms from. A trackpad pinch registers no pointers.
    if (this.pointers.size >= 2) return;

    const delta = ZOOM_DELTA_DIVISOR * (1 / ratio - 1);
    if (delta === 0) return;
    this.eventBus.emit(new ZoomEvent(event.clientX, event.clientY, delta));
  }

  private onPointerMove(event: PointerEvent) {
    this.clearReleasedModifiers(event);
    if (event.pointerId === this.armyPointer) {
      this.lastMouseX = event.clientX;
      this.lastMouseY = event.clientY;
      this.eventBus.emit(new MouseMoveEvent(event.clientX, event.clientY));
      return;
    }
    if (event.pointerType !== "touch") {
      this.lastMouseX = event.clientX;
      this.lastMouseY = event.clientY;
      if (event.movementX || event.movementY) {
        this.eventBus.emit(
          new MouseMoveEvent(event.clientX, event.clientY, isOverHud(event)),
        );
      }
    }

    if (event.button === 1) {
      event.preventDefault();
      return;
    }

    if (event.button > 0) {
      return;
    }

    if (!this.pointerDown) {
      this.eventBus.emit(new MouseOverEvent(event.clientX, event.clientY));
      return;
    }

    if (!this.pointers.has(event.pointerId)) {
      return;
    }

    const passThroughOrigin = this.passThroughPointers.get(event.pointerId);
    if (passThroughOrigin) {
      const distance =
        Math.abs(event.clientX - passThroughOrigin.x) +
        Math.abs(event.clientY - passThroughOrigin.y);
      if (distance >= this.DRAG_THRESHOLD_PX) {
        this.cancelPassThroughDrag(event.pointerId);
      }
      return;
    }
    this.pointers.set(event.pointerId, event);

    if (this.pointers.size === 1) {
      const deltaX = event.clientX - this.lastPointerX;
      const deltaY = event.clientY - this.lastPointerY;
      const moveDist =
        Math.abs(event.clientX - this.lastPointerDownX) +
        Math.abs(event.clientY - this.lastPointerDownY);

      if (
        this.touchPlacementDragState === "candidate" &&
        moveDist >= this.DRAG_THRESHOLD_PX
      ) {
        this.touchPlacementDragState = "active";
      }

      // Cancel long-press if finger moved significantly before timer fires
      if (this.longPressTimer !== null) {
        if (moveDist >= this.DRAG_THRESHOLD_PX) {
          clearTimeout(this.longPressTimer);
          this.longPressTimer = null;
        }
      }

      // If shift is held OR touch long-press is active OR selection box already
      // started, continue emitting selection box updates
      if (this.touchPlacementDragState === "active") {
        this.eventBus.emit(
          new TouchGhostPlacementMoveEvent(event.clientX, event.clientY),
        );
      } else if (this.touchPlacementDragState === "candidate") {
        // Keep a hold that began on the preview stable until the long-press
        // threshold is reached; ordinary touches elsewhere still pan.
      } else if (
        this.selectionBoxActive ||
        this.activeKeys.has(this.keybinds.boxSelectWarships) ||
        this.longPressActive
      ) {
        this.selectionBoxActive = true;
        this.eventBus.emit(
          new WarshipSelectionBoxUpdateEvent(
            this.lastPointerDownX,
            this.lastPointerDownY,
            event.clientX,
            event.clientY,
          ),
        );
      } else {
        this.eventBus.emit(new DragEvent(deltaX, deltaY));
      }

      this.lastPointerX = event.clientX;
      this.lastPointerY = event.clientY;
    } else if (this.pointers.size === 2) {
      const currentPinchDistance = this.getPinchDistance();
      const pinchDelta = currentPinchDistance - this.lastPinchDistance;

      if (Math.abs(pinchDelta) > 1) {
        const zoomCenter = this.getPinchCenter();
        this.eventBus.emit(
          new ZoomEvent(zoomCenter.x, zoomCenter.y, -pinchDelta * 2),
        );
        this.lastPinchDistance = currentPinchDistance;
      }
    }
  }

  private onContextMenu(event: MouseEvent) {
    event.preventDefault();
    if (
      this.lastPointerType === "touch" &&
      this.uiState.ghostStructure !== null
    ) {
      return;
    }
    if (this.gameView.inSpawnPhase()) {
      return;
    }
    if (this.putToolsDown()) return;
    // If a warship/boat is selected, right-click cancels the selection rather
    // than opening the context menu (#4692).
    if (this.unitSelectionActive) {
      this.eventBus.emit(new UnitSelectionEvent(null, false));
      return;
    }
    this.eventBus.emit(new ContextMenuEvent(event.clientX, event.clientY));
  }

  /**
   * Drops the unit in hand and any armed order, and closes the build list.
   * Returns false when there was nothing to put down.
   */
  private putToolsDown(): boolean {
    const ui = this.uiState;
    if (ui.mapTool) {
      ui.mapTool.drop();
      return true;
    }
    const held = ui.ghostStructure !== null;
    const open =
      (ui.buildCategory ?? null) !== null || ui.operationsOpen === true;
    if (!held && !open && armedOrder(ui) === null) return false;
    if (held) this.setGhostStructure(null);
    armOrder(ui, null);
    ui.buildCategory = null;
    ui.operationsOpen = false;
    this.lineNext = false;
    playCue("ui/close");
    this.eventBus.emit(new BuildBarChangedEvent());
    return true;
  }

  public setGhostStructure(
    ghostStructure: PlayerBuildableUnitType | null,
    source: "increase" | "decrease" | "GUIclick" | "hotkey" = "hotkey",
  ) {
    const previousGhostStructure = this.uiState.ghostStructure;
    if (source === "GUIclick" && previousGhostStructure !== ghostStructure) {
      this.eventBus.emit(new CloseViewEvent());
    }
    if (ghostStructure !== null && previousGhostStructure !== ghostStructure) {
      playCue("order/aim");
    }
    if (previousGhostStructure !== null && ghostStructure === null) {
      this.eventBus.emit(new ToggleStructureEvent(null));
    }
    // One thing in hand at a time: a building, or an order.
    if (ghostStructure !== null && armedOrder(this.uiState) !== null) {
      armOrder(this.uiState, null);
      this.eventBus.emit(new BuildBarChangedEvent());
    }

    if (
      this.uiState.ghostStructure === ghostStructure &&
      ghostStructure !== null
    ) {
      if (
        source === "hotkey" &&
        (this.gameView.updatesSinceLastTick?.() === null ||
          this.gameView.isCatchingUp?.() ||
          this.gameView.isPaused?.())
      ) {
        return;
      }

      const currentMultiplier = this.uiState.upgradeMultiplier ?? 1;
      switch (source) {
        case "GUIclick":
        case "hotkey":
          if (!this.userSettings.buildMultiplierCycle()) {
            return;
          }
          // first jump goes 1 -> 5 as before
          this.uiState.upgradeMultiplier =
            currentMultiplier === 1 ? 5 : currentMultiplier + 5;
          // allow going back to 1 quickly by using hotkey.
          if (this.uiState.upgradeMultiplier > MAX_UPGRADE_AMOUNT) {
            this.uiState.upgradeMultiplier = 1;
          }
          break;
        case "increase":
          // clamp mouse wheel users to max, and to what the gold allows
          this.uiState.upgradeMultiplier = Math.min(
            currentMultiplier + 1,
            MAX_UPGRADE_AMOUNT,
            Math.max(1, this.bulkLimit(ghostStructure)),
          );
          break;
        case "decrease":
          // decrease only if above 1, we do not clear ghosts with scrollDown
          this.uiState.upgradeMultiplier =
            currentMultiplier > 1 ? currentMultiplier - 1 : 1;
          break;
      }
    } else {
      this.uiState.upgradeMultiplier = 1;
      this.uiState.ghostStructure = ghostStructure;
    }
  }

  /**
   * Parses a keybind value that may include a "Shift+" prefix.
   * e.g. "Shift+KeyB" → { shift: true, code: "KeyB" }
   *      "KeyB"       → { shift: false, code: "KeyB" }
   */
  private parseKeybind(value: string): { shift: boolean; code: string } {
    if (value?.startsWith("Shift+")) {
      return { shift: true, code: value.slice(6) };
    }
    return { shift: false, code: value };
  }

  /**
   * Returns true if the keyboard event matches the given keybind value,
   * including optional Shift+ prefix support.
   */
  private keybindMatchesEvent(
    e: KeyboardEvent | { shiftKey: boolean; code: string },
    keybindValue: string,
    ignoreShift = false,
  ): boolean {
    const parsed = this.parseKeybind(keybindValue);
    return (
      e.code === parsed.code && (ignoreShift || e.shiftKey === parsed.shift)
    );
  }

  private isShiftHeld(): boolean {
    return this.shiftHeld;
  }

  /**
   * Evaluates whether a continuous movement or zoom action is currently active.
   *
   * A binding is active when its physical key is held in `activeKeys` and its
   * Shift-modifier condition is satisfied:
   * - Shift-modified bindings (e.g. "Shift+ArrowUp") require Shift to be held.
   *   Releasing Shift while the physical key remains held stops the action.
   *   Pressing Shift while the physical key is already held activates the action.
   * - Unmodified bindings (e.g. "ArrowUp") require Shift NOT to be held.
   *   This ensures unmodified controls do not activate when Shift is held for
   *   other actions (such as warship box selection).
   * - Unbound ("Null" or undefined) bindings never activate.
   */
  private isContinuousActionActive(keybindValue: string | undefined): boolean {
    if (!keybindValue || keybindValue === "Null") {
      return false;
    }
    const { shift, code } = this.parseKeybind(keybindValue);
    if (!this.activeKeys.has(code)) {
      return false;
    }
    const shiftHeld = this.isShiftHeld();
    return shift ? shiftHeld : !shiftHeld;
  }

  private getContinuousBindings(): string[] {
    const bindings = [
      this.keybinds.moveUp,
      this.keybinds.moveUpArrow,
      this.keybinds.moveDown,
      this.keybinds.moveDownArrow,
      this.keybinds.moveLeft,
      this.keybinds.moveLeftArrow,
      this.keybinds.moveRight,
      this.keybinds.moveRightArrow,
      this.keybinds.zoomOut,
      this.keybinds.zoomOutMinus,
      this.keybinds.zoomOutNumpad,
      this.keybinds.zoomIn,
      this.keybinds.zoomInEqual,
      this.keybinds.zoomInNumpad,
      this.keybinds.attackRatioDown,
      this.keybinds.attackRatioUp,
      this.keybinds.centerCamera,
    ];
    return bindings.filter(
      (k): k is string => typeof k === "string" && k !== "" && k !== "Null",
    );
  }

  private getZoomPhysicalCodes(): string[] {
    const configured = [this.keybinds.zoomIn, this.keybinds.zoomOut]
      .filter((code): code is string => Boolean(code) && code !== "Null")
      .map((code) => this.parseKeybind(code).code);
    return ["Minus", "Equal", "NumpadAdd", "NumpadSubtract", ...configured];
  }

  /** Whether the reset-graphics modifier (keybinds.altKey) is held. */
  private resetGfxModifierHeld(e: KeyboardEvent): boolean {
    if (
      this.keybinds.altKey === "AltLeft" ||
      this.keybinds.altKey === "AltRight"
    ) {
      return e.altKey && !e.ctrlKey;
    }
    if (
      this.keybinds.altKey === "ControlLeft" ||
      this.keybinds.altKey === "ControlRight"
    ) {
      return e.ctrlKey;
    }
    if (
      this.keybinds.altKey === "ShiftLeft" ||
      this.keybinds.altKey === "ShiftRight"
    ) {
      return e.shiftKey;
    }
    if (
      this.keybinds.altKey === "MetaLeft" ||
      this.keybinds.altKey === "MetaRight"
    ) {
      return e.metaKey;
    }
    return this.activeKeys.has(this.keybinds.altKey);
  }

  /**
   * Add a keybind that activates on one press
   * @param keybind The keybind that is being activated
   * @param event The code to be executed when this keybind is pressed
   * @param conditionsOrOptions Conditions that get the keyboard event passed to them, or options like ignoreShift
   */
  private addKeybindAndEvent(
    keybind: string,
    event: (type: KeyboardEvent) => any,
    ...conditionsOrOptions: Array<
      ((type: KeyboardEvent) => any) | { ignoreShift?: boolean }
    >
  ) {
    let ignoreShift: boolean | undefined;
    const conditions: Array<(type: KeyboardEvent) => boolean> = [];
    for (const item of conditionsOrOptions) {
      if (typeof item === "function") {
        conditions.push(item);
      } else if (item && typeof item === "object") {
        ignoreShift = item.ignoreShift;
      }
    }
    const entry: KeybindEntry = {
      handler: event,
      conditions,
      ignoreShift,
    };
    this.keybindAndEvent.push([keybind, entry]);
  }

  /**
   * Resolves a keyup code to a build action: exact code match first, then digit/Numpad alias.
   * Returns the UnitType to set as ghost, or null if no build keybind matched.
   */
  private resolveBuildKeybind(
    code: string,
    shiftKey: boolean,
  ): PlayerBuildableUnitType | null {
    const buildKeybinds: ReadonlyArray<{
      key: string;
      type: PlayerBuildableUnitType;
    }> = [
      { key: "buildCity", type: UnitType.City },
      { key: "buildFactory", type: UnitType.Factory },
      { key: "buildPort", type: UnitType.Port },
      { key: "buildDefensePost", type: UnitType.DefensePost },
      { key: "buildMissileSilo", type: UnitType.MissileSilo },
      { key: "buildSamLauncher", type: UnitType.SAMLauncher },
      { key: "buildAtomBomb", type: UnitType.AtomBomb },
      { key: "buildHydrogenBomb", type: UnitType.HydrogenBomb },
      { key: "buildWarship", type: UnitType.Warship },
      { key: "buildMIRV", type: UnitType.MIRV },
    ];
    // SovNation: the plain digits belong to the build bar's categories; a
    // build keybind still works on a letter or with Shift, and Shift+Numpad
    // stands for Shift+Digit.
    const digit = digitOfCode(code);
    // 0 opens no category, and alone it must not take OpenFront's MIRV.
    if (!shiftKey && /^(?:Digit|Numpad)\d$/.test(code)) return null;
    for (const { key, type } of buildKeybinds) {
      if (this.keybindMatchesEvent({ code, shiftKey }, this.keybinds[key]))
        return type;
    }
    if (digit !== null) {
      const alias = code.startsWith("Numpad")
        ? `Digit${digit % 10}`
        : `Numpad${digit % 10}`;
      for (const { key, type } of buildKeybinds) {
        if (
          this.keybindMatchesEvent(
            { code: alias, shiftKey },
            this.keybinds[key],
          )
        )
          return type;
      }
    }
    return null;
  }

  /** Most of a unit the gold buys at once, given by the build bar. */
  private bulkLimit: (type: UnitType) => number = () => MAX_UPGRADE_AMOUNT;

  setBulkLimit(limit: (type: UnitType) => number): void {
    this.bulkLimit = limit;
  }

  /** A digit opened a build menu: the next one picks its line. */
  private lineNext = false;

  /**
   * SovNation build bar keys, one rule: two digits, the menu (1–6) then the
   * line (1–9). With a unit in hand the next digit is a menu again, so a
   * digit never means "a line" to a player who expects a menu. The same two
   * digits again buy one more of it, up to what the gold allows (then back
   * to one).
   */
  private onBuildDigit(digit: number): void {
    const ui = this.uiState;
    if (this.gameView.config().gameConfig().tutorial) {
      if (digit === 1) this.setGhostStructure(UnitType.AtomBomb);
      return;
    }
    // The Operations board is up: the digits are its orders.
    if (ui.operationsOpen === true) {
      this.eventBus.emit(new PickOperationEvent(digit));
      return;
    }
    const open = ui.buildCategory ?? null;
    const held = ui.ghostStructure !== null || armedOrder(ui) !== null;
    if (open === null || (held && !this.lineNext)) {
      if (digit > BUILD_CATEGORIES.length) return;
      this.lineNext = true;
      if (open !== digit - 1) {
        this.eventBus.emit(new PanelOpenedEvent("build"));
        // Another menu: what the last one put in hand goes back.
        this.setGhostStructure(null);
        armOrder(ui, null);
        ui.buildCategory = digit - 1;
        playCue("ui/select");
      }
      this.eventBus.emit(new BuildBarChangedEvent());
      return;
    }
    const order = BUILD_CATEGORIES[open]?.orders?.[digit - 1];
    if (order !== undefined) {
      this.lineNext = false;
      this.eventBus.emit(new PickInfluenceEvent(order.kind));
      return;
    }
    const item = BUILD_CATEGORIES[open]?.items[digit - 1];
    if (item === undefined) return;
    this.lineNext = false;
    armOrder(ui, null);
    if (this.gameView.config().isUnitDisabled(item.type)) return;
    if (ui.ghostStructure === item.type) {
      if (isBulkBuyable(item.type)) {
        const max = Math.max(1, this.bulkLimit(item.type));
        ui.upgradeMultiplier =
          (ui.upgradeMultiplier ?? 1) >= max
            ? 1
            : (ui.upgradeMultiplier ?? 1) + 1;
      }
    } else {
      this.setGhostStructure(item.type);
    }
    this.eventBus.emit(new BuildBarChangedEvent());
  }

  // Dead players and spectators keep the build hotkeys: their ghost can't
  // build, but it shows SAM ranges and the nuke radius.
  private canUseBuildKeybinds(): boolean {
    return !this.gameView.inSpawnPhase();
  }

  private getPinchDistance(): number {
    const pointerEvents = Array.from(this.pointers.values());
    const dx = pointerEvents[0].clientX - pointerEvents[1].clientX;
    const dy = pointerEvents[0].clientY - pointerEvents[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  private getPinchCenter(): { x: number; y: number } {
    const pointerEvents = Array.from(this.pointers.values());
    return {
      x: (pointerEvents[0].clientX + pointerEvents[1].clientX) / 2,
      y: (pointerEvents[0].clientY + pointerEvents[1].clientY) / 2,
    };
  }

  private isTextInputTarget(target: EventTarget | null): boolean {
    const element = target as HTMLElement | null;
    if (!element) return false;
    // The keybind editor captures a raw key press on its own button and only
    // calls preventDefault(). Now that keybinds are editable in-game, binding
    // e.g. KeyG would otherwise also fire the ground attack behind the modal.
    if (
      typeof element.closest === "function" &&
      element.closest("setting-keybind") !== null
    ) {
      return true;
    }
    if (element.tagName === "TEXTAREA" || element.isContentEditable) {
      return true;
    }
    if (element.tagName === "INPUT") {
      const input = element as HTMLInputElement;
      if (input.type === "range") {
        return false;
      }
      return true;
    }
    return false;
  }

  private stopPanning(): void {
    if (this.moveInterval !== null) clearInterval(this.moveInterval);
    this.moveInterval = null;
  }

  destroy() {
    this.stopPanning();
    globalThis.removeEventListener(
      `${USER_SETTINGS_CHANGED_EVENT}:${KEYBINDS_KEY}`,
      this.onKeybindsChanged,
    );
    this.listenerAbort?.abort();
    this.listenerAbort = null;
    this.eventBus.off(EmojiTableVisibleEvent, this.onEmojiTableVisible);
    this.eventBus.off(AlternateViewEvent, this.onStudyView);
    this.eventBus.off(UnitSelectionEvent, this.onUnitSelection);
    // Includes the 800ms long-press timer a touch pointerdown arms: aborting
    // the listeners does not cancel it, so without this it can still fire
    // after teardown, emitting TouchLongPressStartEvent on the page-global
    // bus, into the next game, and setting the cursor on a canvas the
    // renderer has already removed.
    this.resetPointerState();
    this.activeKeys.clear();
    this.uiState.preventStacking = false;
    this.zoomKeysHeldBeforeControl.clear();
    this.shiftHeld = false;
    this.emojiTableOpen = false;
    this.emojiKeysDown.clear();
    this.keybindAndEvent = [];
    this.keybinds = {};
  }
}
