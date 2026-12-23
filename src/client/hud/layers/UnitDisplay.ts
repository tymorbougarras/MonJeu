import {
  BuildableUnit,
  BuildMenus,
  bulkCost,
  maxBulkAmount,
  Gold,
  MAX_UPGRADE_AMOUNT,
  PlayerBuildableUnitType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_KINDS,
  InfluenceKind,
  isOwnInfluence,
} from "@sovnation/engine-api/game/Influences";
import { renderNumber } from "@sovnation/engine-lib/Format";
import {
  ENDGAME_UNITS,
  ENDGAME_URANIUM_MINUTE,
} from "@sovnation/engine-lib/game/Balance";
import { INFLUENCE_TICKS } from "@sovnation/engine-lib/game/InfluenceRules";
import {
  isResourceType,
  type ResourceType,
} from "@sovnation/engine-lib/game/Resources";
import { EventBus } from "@sovnation/shared/EventBus";
import { html, LitElement, nothing } from "lit";
import "../../components/OfIcon";
import { customElement } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import type { OfIconName } from "../../components/OfIcon";
import { Controller } from "../../Controller";
import {
  ConfirmGhostStructureEvent,
  InputHandler,
  OpenBuildEvent,
  PickInfluenceEvent,
  ToggleStructureEvent,
  TouchGhostPlacementMoveEvent,
  TouchGhostPlacementSelectEvent,
  highlightTypesForUnit,
  isForwardedTouchClick,
} from "../../InputHandler";
import { KeyboardLayoutController } from "../../KeyboardLayout";
import { KEYBOARD_DETECTED_EVENT, Platform } from "../../Platform";
import { playCue } from "../../sound/CuePlayer";
import { drawerCue } from "../../sound/DeskSounds";
import { armedOrder, armOrder, UIState } from "../../UIState";
import { UserSettings } from "../../UserSettings";
import {
  compactKeyLabel,
  renderClock,
  resolveKeybindLabel,
  translateText,
} from "../../Utils";
import { GameView } from "../../view";
import type { PlayerView } from "../../view/PlayerView";
import {
  BUILD_CATEGORIES,
  BuildBarChangedEvent,
  BuildCategory,
  categoryOf,
  InfluenceItem,
  isBulkBuyable,
} from "../BuildCategories";
import { buildFact, ownsRegionFor } from "../BuildFacts";
import {
  armInfluence,
  influenceDesk,
  influenceFact,
  influenceStatus,
  nextBountySum,
  priceText,
  statusNote,
  statusReason,
} from "../Influence";
import { foldForOthers, PanelOpenedEvent } from "../OnePanel";
import { PageClass } from "../PageClass";
import {
  refusalText,
  showRefusal,
  siloWait,
  truceSecondsLeft,
} from "../Refusal";
import { airBases, freeHangars } from "../Strikes";
import { TutorialHighlight, TutorialHighlightEvent } from "../Tutorial";
import { ghostLeave } from "./lib/ghostLeave";

/** Why a unit can or cannot be picked: no gold for it, or something it needs is missing. */
type BuildState = "ready" | "poor" | "locked";

/** What picking a unit depends on, read once per render. */
interface BuildNeeds {
  gold: Gold;
  hasSilo: boolean;
  hasPort: boolean;
  /** An airport or a carrier in service, for bombers, and its free places. */
  hasAirBase: boolean;
  hangars: number;
  /** Seconds of play so far. */
  elapsed: number;
}

/**
 * How much of a unit's price I already have, 0 to 1, for the bar under its
 * icon: full when I can buy it, empty when it is locked. By steps of a
 * twentieth, as drawnState() reads it: the bar glides to each new value, and
 * a treasury that rises ten times a second would keep it gliding for ever.
 */
function affordShare(gold: Gold, price: Gold, state: BuildState): number {
  if (state === "locked") return 0;
  if (state === "ready" || price <= 0n) return 1;
  return Math.min(1, Number((gold * 20n) / price) / 20);
}

/** The bombs' place in the build bar. */
const NUCLEAR_CATEGORY = BUILD_CATEGORIES.findIndex((c) => c.key === "nuclear");
/** Where Influence is: orders, not buildings. */
const INFLUENCE_CATEGORY = BUILD_CATEGORIES.findIndex(
  (c) => c.orders !== undefined,
);

/** What the open list says at its foot, by category. */
const HINTS: Readonly<Record<string, string>> = {
  nuclear: "sovnation.hud.build_hint_nuclear",
  forces: "sovnation.hud.build_hint_sea",
  influence: "sovnation.hud.build_hint_influence",
};

/** What goes elsewhere than the rest of its category. */
const ITEM_HINTS: ReadonlyMap<UnitType | null, string> = new Map([
  [UnitType.MilitaryBridge, "sovnation.hud.build_hint_bridge"],
  [UnitType.Bomber, "sovnation.hud.build_hint_bomber"],
]);

/** How often the resources my land holds are looked up again. */
const REGION_CHECK_MS = 4000;

/** How long the pointer rests on an item, with another one in hand. */
const REST_ON_ITEM_MS = 140;
/** Quantities the hover menu offers, before "max". */
const QUANTITY_STEPS = [1, 2, 5, 10] as const;

// Look. Sizes, colours, radii and spacing of each part live here, so a
// change of look is one edit. The templates below only hold structure.
// The border is a real one: the tutorial highlight in styles.css recolours it.
// From lg a tile is at least 44px wide, so the row does not shift when a
// count goes from 9 to 10, and wider when its count needs it (1.19K), so the
// count never spills over the tiles beside it. The side padding keeps a wide
// count off the border.
// The column's scroller gets 100dvh - 5.5rem and ten tiles need ten heights
// plus nine 2px gaps (1.125rem), so on short screens the tiles shrink, down
// to 36px, instead of scrolling. From 586px tall they stay 48px. Without a
// mouse the column is 30px wide, for its 24px icons.
const TILE =
  "relative flex w-full items-center justify-center rounded-xl border px-1.5 text-white cursor-pointer transition-colors h-13 lg:min-w-17 side-bar:h-[clamp(2.25rem,calc((100dvh/var(--hud-zoom,1)-6.625rem)/10),3rem)] side-bar:min-w-6.5";
// The armed unit (picked, waiting for a spot on the map) is filled blue.
const TILE_SELECTION = {
  idle: "border-white/15 pointer-fine:hover:bg-white/10 active:bg-white/15",
  selected:
    "border-aquarius bg-malibu-blue/25 pointer-fine:hover:bg-malibu-blue/35",
} as const;
// A unit you cannot build dims its icon and count but keeps its tile's edge,
// so at the start of a game the bar does not look switched off.
// A locked one (no silo for a bomb, no port for a warship) dims further.
const ICON_STATE: Record<BuildState, string> = {
  ready: "",
  poor: "opacity-50",
  locked: "opacity-30",
};
// What a tile holds sits in a grid, so none of it runs into the rest, with
// at least 1.5px between any two parts and between a part and the border.
// In a row the icon is on the start side and beside it the hotkey sits over
// the count (or the lock), in rows of 12px and 10px: every tile's key is at
// the same height, and the 30px tile leaves 2px above and below them.
// The key's column keeps the keycap's 12px, and a key wider than its column
// (a Shift bind in a window under about 480px) is cut there, not drawn over
// the icon.
// The column has no count: the hotkey goes above the icon and the lock below
// it. Their bands share what the icon leaves, so the icon is in the same
// place in every 48px tile; a band never gets less than its part and a
// 1.5px margin on each side of it. The column is a size container, so a
// shorter tile can drop what no longer fits (see ICON_KEYED and
// HOTKEY_LOCKED).
// Without a keyboard (a touch screen nobody has typed on) there are no keys
// to show: the column's icons are then 24px (KEYLESS).
const CONTENT =
  "grid min-w-0 grid-rows-[1.25rem_1.25rem] items-center gap-x-1 gap-y-0.5 side-bar:size-full side-bar:[container-type:size] side-bar:grid-cols-1 side-bar:grid-rows-[1fr_auto_1fr] side-bar:gap-0 side-bar:justify-items-center";
const ICON = "col-start-1 row-span-2 side-bar:row-[2]";
// With a key over it, the column's icon is as big as in a row: in a 26px tile
// a larger one would touch the sides. On the shortest tiles (under 38.5px) it
// gives up 3px, so the key's band keeps its margin.
const ICON_KEYED = "side-bar:[@container(height<36.5px)]:[zoom:0.85]";
// A 48px column tile holds a key, an icon and a lock only with the icon 2px
// smaller. A shorter one drops the key instead (HOTKEY_LOCKED).
const ICON_CROWDED = "side-bar:[@container(height>=46px)]:[zoom:0.9]";
// The row's columns: the icon, then the key over the count or the lock. With
// nothing for the second (no key, no lock, and no count: a bomb never has
// one, and below lg no tile shows it), one column keeps the icon in the
// middle.
const COLUMNS = {
  two: "grid-cols-[auto_minmax(0.75rem,auto)]",
  countOnly: "grid-cols-[auto_minmax(0.75rem,auto)] max-lg:grid-cols-1",
  one: "grid-cols-1",
} as const;
// Without keys the column is 30px wide and its icon 24px. Over a lock the
// icon fits from 40.5px tall; on shorter tiles it is 19px.
const KEYLESS = {
  tile: "side-bar:min-w-7.5",
  open: "side-bar:[zoom:1.2]",
  locked:
    "side-bar:[@container(height>=38.5px)]:[zoom:1.2] side-bar:[@container(height<38.5px)]:[zoom:0.95]",
} as const;
// In place of the count from lg, under the hotkey.
const LOCK =
  "col-start-2 row-start-2 justify-self-end text-white/60 side-bar:col-[1] side-bar:row-[3] side-bar:justify-self-center side-bar:my-[1.5px]";
const REASON_STATE: Record<Exclude<BuildState, "ready">, string> = {
  poor: "text-red-400",
  locked: "text-white/55",
};
// The price in the details turns red with the reason when you cannot afford
// the unit.
const DETAILS_PRICE: Record<BuildState, string> = {
  ready: "text-cyber-yellow",
  poor: "text-red-400",
  locked: "text-cyber-yellow",
};
// Drawn as a small keycap, so it does not read as a second number over the
// count. It is 12px tall so an accented capital (Å, É) or a cedilla is not
// cut off, in pixels like the column's cutoffs, which a larger browser font
// would otherwise break. A long key name (CapsLock) is cut short rather than
// widen the tile past 32px, or past the room a phone's row leaves it; the
// tooltip has it in full. The 32px is a plain length from lg: there the
// column is sized by its content, and a percentage of it would not hold.
const HOTKEY =
  "col-start-2 row-start-1 justify-self-end h-[18px] min-w-[18px] max-w-10 max-lg:max-w-[min(2.5rem,100%)] truncate rounded-[5px] bg-white/10 px-0.5 text-center text-[10px] leading-[18px] text-white/60 side-bar:col-[1] side-bar:row-[1] side-bar:justify-self-center side-bar:my-[1.5px] side-bar:max-w-full";
// A column tile under 48px has no room for a key, an icon and a lock: a
// locked unit cannot be picked, so its key goes first.
const HOTKEY_LOCKED = "side-bar:[@container(height<46px)]:hidden";
const COUNT =
  "hidden lg:block col-start-2 row-start-2 justify-self-start text-xs leading-none tabular-nums hud-caps";
const COUNT_EMPTY = "text-white/45";

/** How long a build button has to be held before it shows its details (cost etc.) */
const PEEK_HOLD_MS = 450;
/** How long the details stay up after the browser cancels the touch itself. */
const PEEK_GRACE_MS = 1200;

// A unit dragged from the bar sits this far above the finger (about 7mm on a
// phone), so the finger doesn't hide where it will be built.
const DRAG_GHOST_LIFT_PX = 44;

@customElement("unit-display")
export class UnitDisplay extends LitElement implements Controller {
  /** The rest of the page makes room for the open list. */
  readonly pageClass = new PageClass(
    this,
    "with-build-list",
    () => this.querySelector(".sov-build.is-open") !== null,
  );

  public game: GameView;
  public eventBus: EventBus;
  public uiState: UIState;
  public inputHandler: InputHandler;
  private playerBuildables: BuildableUnit[] | null = null;
  // What this render builds from, read once in willUpdate().
  private needs: BuildNeeds = {
    gold: 0n,
    hasSilo: false,
    hasPort: false,
    hasAirBase: false,
    hangars: 0,
    elapsed: 0,
  };
  // drawnState() as of the bar's last render, whatever asked for it.
  private lastDrawnState: string | null = null;
  // A measure of the hidden actions waits for the next frame.
  private measureQueued = false;
  private keybinds: Record<string, { value: string; key: string }> = {};
  private keyboardLayout = new KeyboardLayoutController(this);
  /** Levels owned of each unit the bar counts, as of the last tick. */
  // Every counted unit starts at 0, so the first tick that finds none
  // changes nothing the bar draws.
  private counts = new Map<UnitType, number>(
    BUILD_CATEGORIES.flatMap((category) =>
      category.items.flatMap((item): [UnitType, number][] =>
        item.counted ? [[item.type, 0]] : [],
      ),
    ),
  );
  /** The quantity menu stays open while the pointer is over it. */
  private overQuantityMenu = false;
  private quantityCloseTimer: ReturnType<typeof setTimeout> | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private placedTooltip: HTMLElement | null = null;
  /** The Influence under the pointer, for its card. */
  private hoveredOrder: {
    item: InfluenceItem;
    hotkey: string;
    element: HTMLElement;
  } | null = null;
  private allDisabled = false;
  private enabledUnitCount = 0;
  private tutorialMode = false;
  private _hoveredUnitTooltip: {
    unitType: PlayerBuildableUnitType;
    structureKey: string;
    hotkey: string;
    element: HTMLElement;
  } | null = null;
  /**
   * The unit the player is holding down. A touch device has no hover, so a
   * press-and-hold is how the cost and description are read before the unit
   * is picked.
   */
  private _peekedUnitTooltip: {
    unitType: PlayerBuildableUnitType;
    structureKey: string;
    hotkey: string; //touch device may still have a keyboard
    element: HTMLElement;
  } | null = null;
  private peekTimer: ReturnType<typeof setTimeout> | null = null;
  private peekGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private suppressNextClick = false;
  // Keep the hold's release click suppressed, but not a later physical click.
  private suppressReleaseClick = false;
  private lastTouchClickItem: HTMLElement | null = null;
  private peekPointerId: number | null = null;
  private peekTouchIdentifier: number | null = null;
  private activeTouchIdentifiers = new Set<number>();
  // Where the tooltip is centred along the bar, in the bar's own coordinates:
  // x for the bottom row, y for the side column. Kept for the clamp after the
  // render, since the tooltip cannot be measured before it exists.
  private _tooltipCenter: number | null = null;
  private tutorialHighlight: PlayerBuildableUnitType | null = null;
  // Whether the build bar has actions hidden off either edge. The fade on that
  // edge tells the player there is more to scroll to.
  private moreActionsStart = false;
  private moreActionsEnd = false;
  /** Rows of the dock's open list that are still under its bottom edge. */
  private rowsBelow = 0;
  /** The item in hand at the last render: a new one is brought into view. */
  private shownInHand: string | null = null;
  private observedScroller: HTMLElement | null = null;
  // Tells when the bar or its actions change size, which can hide actions
  // off an edge or bring them back.
  private scrollerResize: ResizeObserver | null = null;
  // Below lg in portrait the bar is a column on the right edge of the
  // screen, scrolling up and down; everywhere else it is a row in the bottom
  // panel. Matches the `side-bar:` variant (styles.css) used by the bar and
  // its host in index.html. Kept: a list's `matches` follows the window.
  private readonly sideBarQuery: MediaQueryList | null =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(width < 64rem) and (orientation: portrait)")
      : null;
  /**
   * Wide screens (lg, not upright): the build dock, a column of the five
   * categories on the left with the open one's list beside it (the art
   * directions' layout, 15 Dec 2026).
   */
  private readonly dockQuery: MediaQueryList | null =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 64rem)")
      : null;
  private windowListenersAttached = false;
  /**
   * A touch on a build button that may become a drag onto the map. It
   * becomes active once the finger leaves the bar: the unit is picked and
   * its ghost follows the finger. Letting go on the map builds there; letting
   * go back over the bar cancels.
   */
  private placeDrag: {
    pointerId: number;
    unitType: PlayerBuildableUnitType;
    active: boolean;
  } | null = null;

  createRenderRoot() {
    return this;
  }

  init() {
    const config = this.game.config();
    const userSettings = new UserSettings();

    this.keybinds = userSettings.parsedUserKeybinds();

    this.tutorialMode = config.gameConfig().tutorial ?? false;
    // The bar is hidden on small screens, where the radial menu builds, but
    // the onboarding tutorial fires its atom bomb from here on every screen.
    if (this.tutorialMode) this.classList.remove("hidden");

    this.enabledUnitCount = BuildMenus.types.filter((unitType) =>
      this.isUnitDisplayed(unitType),
    ).length;
    this.allDisabled = this.enabledUnitCount === 0;

    const highlightUnits: Partial<
      Record<TutorialHighlight, PlayerBuildableUnitType>
    > = {
      city: UnitType.City,
      port: UnitType.Port,
      defense_post: UnitType.DefensePost,
      factory: UnitType.Factory,
      warship: UnitType.Warship,
      silo: UnitType.MissileSilo,
      atom: UnitType.AtomBomb,
      hydrogen: UnitType.HydrogenBomb,
      mirv: UnitType.MIRV,
      sam: UnitType.SAMLauncher,
    };
    this.inputHandler?.setBulkLimit?.((type) => this.maxAffordable(type));
    this.eventBus.on(BuildBarChangedEvent, () => this.requestUpdate());
    // In a pause no tick redraws the prices the engine answers.
    influenceDesk(this.game).listen(() => {
      if (this.uiState.buildCategory === INFLUENCE_CATEGORY) {
        this.requestUpdate();
      }
    });
    this.listenToPanels();
    this.eventBus.on(OpenBuildEvent, (e) => this.openOn(e.type));
    this.eventBus.on(PickInfluenceEvent, (e) => this.pickInfluence(e.kind));
    this.eventBus.on(TutorialHighlightEvent, (e) => {
      this.tutorialHighlight = (e.target && highlightUnits[e.target]) ?? null;
      this.requestUpdate();
    });
    this.requestUpdate();
  }

  connectedCallback() {
    super.connectedCallback();
    if (this.windowListenersAttached) return;
    window.addEventListener("resize", this.onLayoutChange);
    window.addEventListener(
      KEYBOARD_DETECTED_EVENT,
      this.handleKeyboardDetected,
    );
    document.addEventListener("pointerdown", this.handleDocumentPointerDown);
    document.addEventListener("pointermove", this.handleDocumentPointerMove);
    document.addEventListener("pointerup", this.handleDocumentPointerUp);
    document.addEventListener(
      "pointercancel",
      this.handleDocumentPointerCancel,
    );
    document.addEventListener("touchstart", this.handlePeekTouchEvent, true);
    document.addEventListener("touchend", this.handlePeekTouchEvent, true);
    document.addEventListener("touchcancel", this.handlePeekTouchEvent, true);
    this.windowListenersAttached = true;
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener("resize", this.onLayoutChange);
    window.removeEventListener(
      KEYBOARD_DETECTED_EVENT,
      this.handleKeyboardDetected,
    );
    document.removeEventListener("pointerdown", this.handleDocumentPointerDown);
    document.removeEventListener("pointermove", this.handleDocumentPointerMove);
    document.removeEventListener("pointerup", this.handleDocumentPointerUp);
    document.removeEventListener(
      "pointercancel",
      this.handleDocumentPointerCancel,
    );
    document.removeEventListener("touchstart", this.handlePeekTouchEvent, true);
    document.removeEventListener("touchend", this.handlePeekTouchEvent, true);
    document.removeEventListener(
      "touchcancel",
      this.handlePeekTouchEvent,
      true,
    );
    this.dismissPeek();
    this.forgetHover();
    this.placeDrag = null;
    this.activeTouchIdentifiers.clear();
    this.suppressNextClick = false;
    this.suppressReleaseClick = false;
    this.clearTouchClickTarget();
    this.scrollerResize?.disconnect();
    this.scrollerResize = null;
    this.observedScroller = null;
    this.windowListenersAttached = false;
  }

  /** The bar moved or resized: the tooltip and the edge fades have to follow. */
  private onLayoutChange = () => {
    this.measureScrollState();
    this.requestUpdate();
  };

  /**
   * A keyboard can show up after the page loaded (a tablet with a Bluetooth
   * keyboard, a desktop user who only now typed). Show the hotkeys from then on.
   */
  private handleKeyboardDetected = () => {
    this.requestUpdate();
  };

  /**
   * Holding a build button shows its cost and description. Touch devices have
   * no hover, and a tap selects the unit right away, so the details need a
   * press of their own.
   */
  private startPeek = (
    event: PointerEvent,
    unitType: PlayerBuildableUnitType,
    structureKey: string,
    hotkey: string,
  ) => {
    if (event.pointerType !== "touch") return;
    // A new press replaces the peek of the previous one.
    this.dismissPeek();
    this.peekPointerId = event.pointerId;
    // The press that follows is a new gesture: it may select the unit.
    this.suppressNextClick = false;
    const element = event.currentTarget as HTMLElement;
    this.peekTimer = setTimeout(() => {
      this.peekTimer = null;
      // The hold becomes a peek: releasing it must not select the unit.
      this.suppressNextClick = true;
      this._peekedUnitTooltip = { unitType, structureKey, hotkey, element };
      this.requestUpdate();
    }, PEEK_HOLD_MS);
  };

  private cancelPeekTimer() {
    if (this.peekTimer === null) return;
    clearTimeout(this.peekTimer);
    this.peekTimer = null;
  }

  private dismissPeek() {
    this.cancelPeekTimer();
    this.peekPointerId = null;
    this.peekTouchIdentifier = null;
    if (this.peekGraceTimer !== null) {
      clearTimeout(this.peekGraceTimer);
      this.peekGraceTimer = null;
    }
    if (this._peekedUnitTooltip === null) return;
    this._peekedUnitTooltip = null;
    this.requestUpdate();
  }

  /** A press outside the bar dismisses the peek it opened. */
  private handleDocumentPointerDown = (event: PointerEvent) => {
    this.suppressReleaseClick = false;
    if (event.pointerType !== "touch") this.clearTouchClickTarget();
    if (this._peekedUnitTooltip === null) return;
    const root = this.querySelector(".unit-display-root");
    if (root && event.target instanceof Node && root.contains(event.target)) {
      return;
    }
    this.dismissPeek();
  };

  private armPlaceDrag(event: PointerEvent, unitType: PlayerBuildableUnitType) {
    if (event.pointerType !== "touch") return;
    this.placeDrag = { pointerId: event.pointerId, unitType, active: false };
  }

  private isOverBar(x: number, y: number): boolean {
    const bounds =
      this.querySelector(".unit-display-root")?.getBoundingClientRect();
    return (
      bounds !== undefined &&
      x >= bounds.left &&
      x <= bounds.right &&
      y >= bounds.top &&
      y <= bounds.bottom
    );
  }

  /**
   * The touch keeps its button as target (implicit pointer capture), so its
   * moves arrive here even over the map, and the map's input never sees it.
   */
  private handleDocumentPointerMove = (event: PointerEvent) => {
    const drag = this.placeDrag;
    if (drag === null || drag.pointerId !== event.pointerId) return;
    if (!drag.active) {
      if (this.isOverBar(event.clientX, event.clientY)) return;
      if (!this.canBuild(drag.unitType)) {
        this.placeDrag = null;
        return;
      }
      drag.active = true;
      // A drag is not a hold: no details, and no selection on release.
      this.dismissPeek();
      // Picking the unit that's already held would raise its upgrade
      // multiplier, as a second click does.
      if (this.uiState.ghostStructure !== drag.unitType) {
        this.inputHandler.setGhostStructure(drag.unitType, "GUIclick");
      }
      this.eventBus?.emit(new TouchGhostPlacementSelectEvent());
      this.eventBus?.emit(
        new ToggleStructureEvent(highlightTypesForUnit(drag.unitType)),
      );
      this.requestUpdate();
    }
    this.eventBus?.emit(
      new TouchGhostPlacementMoveEvent(
        event.clientX,
        event.clientY - DRAG_GHOST_LIFT_PX,
      ),
    );
  };

  /**
   * Ends a drag from the bar: a release on the map builds where the ghost
   * is, just above the finger. Either way the unit is dropped afterwards.
   * Returns whether the pointer was dragging, so the hold logic skips it.
   */
  private finishPlaceDrag(event: PointerEvent): boolean {
    const drag = this.placeDrag;
    if (drag === null || drag.pointerId !== event.pointerId) return false;
    this.placeDrag = null;
    if (!drag.active) return false;
    this.suppressReleaseClick = true;
    if (
      event.type === "pointerup" &&
      !this.isOverBar(event.clientX, event.clientY)
    ) {
      this.eventBus?.emit(
        new TouchGhostPlacementMoveEvent(
          event.clientX,
          event.clientY - DRAG_GHOST_LIFT_PX,
        ),
      );
      // Letting go ends the placement: the unit is dropped whether it builds
      // there or not, nukes included.
      this.eventBus?.emit(new ConfirmGhostStructureEvent(true));
    } else {
      this.inputHandler.setGhostStructure(null, "GUIclick");
    }
    this.requestUpdate();
    return true;
  }

  /** Releasing anywhere ends the hold, wherever the finger ended up. */
  private handleDocumentPointerUp = (event: PointerEvent) => {
    if (this.finishPlaceDrag(event)) return;
    if (this.peekPointerId !== event.pointerId) return;
    this.suppressReleaseClick = this.suppressNextClick;
    this.suppressNextClick = false;
    this.cancelPeekTimer();
    this.peekPointerId = null;
    this.peekTouchIdentifier = null;
    // The details are only useful while the button is held down.
    if (this._peekedUnitTooltip !== null) this.dismissPeek();
  };

  /** Pointer cancellation can precede touchend; the touch event ends the peek. */
  private handleDocumentPointerCancel = (event: PointerEvent) => {
    if (this.finishPlaceDrag(event)) return;
    if (this.peekPointerId !== event.pointerId) return;
    this.cancelPeekTimer();
    if (
      this._peekedUnitTooltip !== null &&
      this.activeTouchIdentifiers.size > 1
    ) {
      this.startPeekGraceTimer();
    }
  };

  private handlePeekTouchEvent = (event: TouchEvent) => {
    const root = this.querySelector(".unit-display-root");
    const isInBuildBar =
      event.target instanceof Node && root?.contains(event.target);
    const changedTouches = Array.from(event.changedTouches);

    if (event.type === "touchstart") {
      this.clearTouchClickTarget();
      for (const touch of changedTouches) {
        this.activeTouchIdentifiers.add(touch.identifier);
      }
      if (isInBuildBar && this.peekTouchIdentifier === null) {
        this.peekTouchIdentifier = changedTouches[0]?.identifier ?? null;
      }
    } else {
      if (event.type === "touchend" && isInBuildBar) {
        this.lastTouchClickItem =
          event.target instanceof Element
            ? event.target.closest<HTMLElement>(".unit-display-grid > div")
            : null;
      }
      const trackedTouchEnded = changedTouches.some(
        (touch) => touch.identifier === this.peekTouchIdentifier,
      );
      for (const touch of changedTouches) {
        this.activeTouchIdentifiers.delete(touch.identifier);
      }

      if (!trackedTouchEnded) return;
      this.peekTouchIdentifier = null;
      this.peekPointerId = null;
      this.cancelPeekTimer();
      if (event.type === "touchend") {
        this.suppressReleaseClick ||= this.suppressNextClick;
        this.suppressNextClick = false;
        if (this._peekedUnitTooltip !== null) this.dismissPeek();
      } else {
        this.clearTouchClickTarget();
        this.suppressNextClick = false;
        this.suppressReleaseClick = false;
        if (this._peekedUnitTooltip !== null) {
          this.startPeekGraceTimer();
        }
      }
    }
  };

  private clearTouchClickTarget() {
    this.lastTouchClickItem = null;
  }

  private isTouchClick(event: Event, item: Element | null): boolean {
    const isTouch =
      (event instanceof PointerEvent && event.pointerType === "touch") ||
      isForwardedTouchClick(event) ||
      (event instanceof MouseEvent &&
        event.detail > 0 &&
        item === this.lastTouchClickItem);
    this.clearTouchClickTarget();
    return isTouch;
  }

  private startPeekGraceTimer() {
    if (this.peekGraceTimer !== null) clearTimeout(this.peekGraceTimer);
    this.peekGraceTimer = setTimeout(() => {
      this.peekGraceTimer = null;
      if (this._peekedUnitTooltip !== null) this.dismissPeek();
    }, PEEK_GRACE_MS);
  }

  private onScroll = () => {
    this.measureScrollState();
    // An open tooltip follows its tile.
    if (this.tooltipOpen()) this.requestUpdate();
  };

  /** Items that slide in overflow the list on the way: measured once there. */
  private onItemSettled = () => {
    this.measureScrollState();
  };

  private isSideBar(): boolean {
    return this.sideBarQuery?.matches === true;
  }

  private isDock(): boolean {
    return !this.isSideBar() && this.dockQuery?.matches === true;
  }

  /**
   * Track which end of the build bar still hides actions, so the fade can
   * point at it. The bar only scrolls where it does not fit, so on a big
   * screen neither end is marked. Measured when the bar scrolls or changes
   * size, never on a tick: read before a render, the sizes would make the
   * browser lay the page out again ten times a second.
   */
  private measureScrollState() {
    const scroller = this.getScroller();
    if (!scroller) return;
    const [scrolled, visible, total] =
      this.isSideBar() || this.isDock()
        ? [scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight]
        : [scroller.scrollLeft, scroller.clientWidth, scroller.scrollWidth];
    const start = scrolled > 1;
    const end = scrolled + visible < total - 1;
    const below = end && this.isDock() ? this.countRowsBelow(scroller) : 0;
    if (
      start === this.moreActionsStart &&
      end === this.moreActionsEnd &&
      below === this.rowsBelow
    ) {
      return;
    }
    this.moreActionsStart = start;
    this.moreActionsEnd = end;
    this.rowsBelow = below;
    this.requestUpdate();
  }

  /** The rows of the open list whose middle is under its bottom edge. */
  private countRowsBelow(scroller: HTMLElement): number {
    const edge = scroller.getBoundingClientRect().bottom;
    return [...(scroller.firstElementChild?.children ?? [])].filter((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return bottom > top && (top + bottom) / 2 > edge;
    }).length;
  }

  /** Down by what the list shows, less a row to keep one's place. */
  private showRowsBelow = () => {
    const scroller = this.getScroller();
    scroller?.scrollBy({ top: Math.max(80, scroller.clientHeight - 70) });
  };

  /**
   * A number key can take in hand an item the open list still hides: the list
   * goes to it.
   */
  private showItemInHand() {
    if (!this.isDock()) return;
    const row =
      this.querySelector<HTMLElement>(
        '.sov-fly-list [role="button"][aria-pressed="true"]',
      )?.closest<HTMLElement>("[data-unit]") ?? null;
    const inHand = row?.dataset.unit ?? null;
    if (inHand === this.shownInHand) return;
    this.shownInHand = inHand;
    row?.scrollIntoView?.({ block: "nearest" });
  }

  private getScroller(): HTMLElement | null {
    return this.querySelector<HTMLElement>(".unit-display-scroll");
  }

  willUpdate() {
    this.leaveWithList();
    const player = this.game?.myPlayer();
    this.needs = this.buildNeeds();
    this.lastDrawnState = player ? this.drawnState(player, this.needs) : null;
  }

  /** Whatever closes the list (its cross, Escape, another panel, an order
   * given), it leaves the same way, with the card beside it. */
  private leaveWithList(): void {
    if (this.tutorialMode || (this.uiState?.buildCategory ?? null) !== null) {
      return;
    }
    const list = this.querySelector(".sov-fly");
    if (list === null) return;
    ghostLeave(this.querySelector(".unit-display-tooltip"));
    ghostLeave(list);
  }

  updated() {
    const scroller = this.getScroller();
    if (scroller !== this.observedScroller) {
      this.observedScroller = scroller;
      this.watchScroller(scroller);
    }
    this.showItemInHand();
    this.measureNextFrame();
    this.clampTooltipToViewport();
  }

  /**
   * What a render changed in the tiles (a count, a lock, the hotkeys once a
   * keyboard shows up) can hide actions without resizing the bar or its
   * grid, which the ResizeObserver would see. So the bar is measured again
   * at the next frame, once the browser has laid it out for that frame
   * anyway, never before a render.
   */
  private measureNextFrame() {
    if (this.measureQueued || typeof requestAnimationFrame !== "function") {
      return;
    }
    this.measureQueued = true;
    requestAnimationFrame(() => {
      this.measureQueued = false;
      if (this.isConnected) this.measureScrollState();
    });
  }

  /**
   * A new bar (the first one, or one drawn again after the spawn phase or a
   * death) is measured once it is laid out, then each time it or its actions
   * change size.
   */
  private watchScroller(scroller: HTMLElement | null) {
    this.scrollerResize?.disconnect();
    if (scroller === null) return;
    if (typeof ResizeObserver === "undefined") {
      this.measureScrollState();
      return;
    }
    this.scrollerResize ??= new ResizeObserver(() => this.measureScrollState());
    this.scrollerResize.observe(scroller);
    const grid = scroller.firstElementChild;
    if (grid !== null) this.scrollerResize.observe(grid);
  }

  /**
   * Keep the tooltip on the mobile screen: next to an edge it would
   * otherwise hang off. The bottom row clamps it sideways, the side column
   * up and down.
   */
  private clampTooltipToViewport() {
    const tooltip = this.querySelector<HTMLElement>(".unit-display-tooltip");
    const root = this.querySelector<HTMLElement>(".unit-display-root");
    if (!tooltip || !root || this._tooltipCenter === null) return;
    const rootBounds = root.getBoundingClientRect();
    const tooltipBounds = tooltip.getBoundingClientRect();
    // Measured on screen, placed in the HUD's zoomed pixels.
    const zoom = root.currentCSSZoom ?? 1;
    const center = this._tooltipCenter * zoom;
    const margin = 8;
    if (this.isDock()) {
      // Placed by its top edge: a long card after a short one grows downwards,
      // and never passes under the bars at the top of the screen.
      const list = this.querySelector(".sov-fly")?.getBoundingClientRect();
      // Its entrance scales the box: the laid out height is the final one.
      const height = tooltip.offsetHeight * zoom || tooltipBounds.height;
      const low = window.innerHeight - margin - height;
      const high = Math.max(margin, Math.min(list?.top ?? margin, low));
      const top = rootBounds.top + center - height / 2;
      const at = Math.max(high, Math.min(top, low));
      // It slides from one item to the next, not into its first place.
      const opens = tooltip !== this.placedTooltip;
      this.placedTooltip = tooltip;
      if (opens) tooltip.style.transition = "none";
      tooltip.style.top = `${(at - rootBounds.top) / zoom}px`;
      if (opens) {
        tooltip.getBoundingClientRect();
        tooltip.style.transition = "";
      }
      return;
    }
    if (this.isSideBar()) {
      let top = rootBounds.top + center - tooltipBounds.height / 2;
      const maxTop = window.innerHeight - margin - tooltipBounds.height;
      if (top > maxTop) top = maxTop;
      if (top < margin) top = margin;
      tooltip.style.top = `${(top - rootBounds.top + tooltipBounds.height / 2) / zoom}px`;
      return;
    }
    // The tooltip is centred on the item, so its left edge sits half its
    // width to the left of that centre.
    let left = rootBounds.left + center - tooltipBounds.width / 2;
    const max = window.innerWidth - margin - tooltipBounds.width;
    if (left < margin) left = margin;
    else if (left > max) left = max;
    // The tooltip is pulled left by half its width with the transform, so the
    // style has to put that half back, or the box ends up twice shifted.
    tooltip.style.left = `${(left - rootBounds.left + tooltipBounds.width / 2) / zoom}px`;
  }

  private cost(item: UnitType): Gold {
    for (const bu of this.playerBuildables ?? []) {
      if (bu.type === item) {
        return bu.cost;
      }
    }
    return 0n;
  }

  // gold() makes a new BigInt and units() filters on every call, so a render
  // reads them once here instead of once per tile.
  private buildNeeds(): BuildNeeds {
    const player = this.game?.myPlayer();
    const bases = player ? airBases(player) : [];
    return {
      gold: player?.gold() ?? 0n,
      hasSilo: (player?.units(UnitType.MissileSilo).length ?? 0) > 0,
      hasPort: (player?.units(UnitType.Port).length ?? 0) > 0,
      hasAirBase: bases.length > 0,
      hangars: player ? freeHangars(player, bases) : 0,
      elapsed: this.game?.elapsedGameSeconds() ?? 0,
    };
  }

  /** Seconds of play from which I may build `item` (sooner with uranium). */
  private opensAt(item: UnitType): number {
    const player = this.game?.myPlayer();
    if (!player || !ENDGAME_UNITS.has(item)) return 0;
    return this.game.config().endgameOpensAtSeconds(player, item);
  }

  /** What `item` can't be built without: a port, a silo, an air base. */
  private missingBase(
    item: UnitType,
    needs: BuildNeeds,
  ): "port" | "missile_silo" | "airport" | null {
    switch (item) {
      case UnitType.AtomBomb:
      case UnitType.HydrogenBomb:
      case UnitType.MIRV:
        return needs.hasSilo ? null : "missile_silo";
      case UnitType.Warship:
      case UnitType.AircraftCarrier:
      case UnitType.Submarine:
        return needs.hasPort ? null : "port";
      case UnitType.Bomber:
        return needs.hasAirBase ? null : "airport";
      default:
        return null;
    }
  }

  // A missing silo or port wins over missing gold: more gold would not help.
  private buildState(item: UnitType, needs = this.buildNeeds()): BuildState {
    if (this.game?.config().isUnitDisabled(item)) return "locked";
    if (this.endgameLocked(item, needs)) return "locked";
    if (isResourceType(item) && !this.hasRegionFor(item)) return "locked";
    if (this.missingBase(item, needs) !== null) return "locked";
    if (item === UnitType.Bomber && needs.hangars === 0) return "locked";
    return this.cost(item) <= needs.gold ? "ready" : "poor";
  }

  /** Which resources my land holds, looked up every few seconds. */
  private regionsHeld = new Map<UnitType, { at: number; held: boolean }>();

  private hasRegionFor(type: ResourceType): boolean {
    const me = this.game?.myPlayer();
    if (!me || !this.game.config().resourceRegions()) return true;
    const known = this.regionsHeld.get(type);
    const now = performance.now();
    if (known !== undefined && now - known.at < REGION_CHECK_MS) {
      return known.held;
    }
    const held = ownsRegionFor(this.game, me, type);
    this.regionsHeld.set(type, { at: now, held });
    return held;
  }

  private canBuild(item: UnitType): boolean {
    return this.buildState(item) === "ready";
  }

  /** SovNation phase 3: nukes, airports, carriers… wait for the endgame. */
  private endgameLocked(item: UnitType, needs: BuildNeeds): boolean {
    return needs.elapsed < this.opensAt(item);
  }

  /** Why a drawn unit cannot be picked. A unit the game disables has no tile. */
  private unbuildableReason(
    item: UnitType,
    state: Exclude<BuildState, "ready">,
    needs = this.buildNeeds(),
  ): string {
    if (state === "poor") return translateText("build_menu.not_enough_money");
    if (this.endgameLocked(item, needs)) {
      const opensAt = this.opensAt(item);
      const opens = translateText("build_menu.endgame_locked", {
        time: renderClock(opensAt),
      });
      return opensAt <= ENDGAME_URANIUM_MINUTE * 60
        ? opens
        : `${opens} ${translateText("build_menu.endgame_uranium", {
            time: renderClock(ENDGAME_URANIUM_MINUTE * 60),
          })}`;
    }
    if (isResourceType(item)) {
      return translateText("build_fact.no_region");
    }
    if (this.missingBase(item, needs) === null) {
      return translateText("build_menu.hangars_full");
    }
    return translateText("build_menu.requires", {
      unit: translateText(
        `unit_type.${this.missingBase(item, needs) ?? "missile_silo"}`,
      ),
    });
  }

  private isUnitDisplayed(unitType: PlayerBuildableUnitType): boolean {
    return (
      !this.game.config().isUnitDisabled(unitType) &&
      (!this.tutorialMode || unitType === UnitType.AtomBomb)
    );
  }

  tick() {
    const player = this.game?.myPlayer();
    if (!player) return;
    player
      .buildables(undefined, BuildMenus.types)
      .then((buildables) => {
        this.playerBuildables = buildables;
      })
      .catch((error) => console.warn("Failed to refresh unit costs", error));
    for (const category of BUILD_CATEGORIES) {
      for (const item of category.items) {
        if (item.counted) {
          this.counts.set(item.type, player.totalUnitLevels(item.type));
        }
      }
    }
    // Most ticks change nothing the bar shows: it draws again only when
    // something did since it last drew, or while a tooltip (with its live
    // cost) is open.
    if (this.drawnState(player) === this.lastDrawnState && !this.tooltipOpen())
      return;
    this.requestUpdate();
  }

  private tooltipOpen(): boolean {
    return (
      this._hoveredUnitTooltip !== null ||
      this._peekedUnitTooltip !== null ||
      this.hoveredOrder !== null
    );
  }

  /**
   * What the bar draws from the game, as a string to compare between ticks:
   * whether it shows, the counts, which unit is held, and each unit's state
   * (locked, too dear or ready), price and how far the gold goes towards it,
   * by steps of a twentieth so that a rising treasury does not redraw the bar
   * on every tick.
   */
  private drawnState(player: PlayerView, needs = this.buildNeeds()): string {
    return [
      this.game.inSpawnPhase(),
      player.isAlive(),
      this.uiState?.ghostStructure,
      this.uiState?.buildCategory,
      this.uiState?.upgradeMultiplier,
      // The missiles' menu counts a silo's reload and the truce down
      this.uiState?.buildCategory === NUCLEAR_CATEGORY &&
        `${siloWait(this.game, player)} ${truceSecondsLeft(this.game)}`,
      this.uiState?.buildCategory === INFLUENCE_CATEGORY &&
        this.drawnInfluences(player),
      ...this.counts.values(),
      ...BuildMenus.types.map((type) => {
        const state = this.buildState(type, needs);
        const price = this.cost(type);
        const share = affordShare(needs.gold, price, state);
        return `${state} ${price} ${Math.floor(share * 20)}`;
      }),
    ].join();
  }

  render() {
    const myPlayer = this.game?.myPlayer();
    if (
      !this.game ||
      !myPlayer ||
      this.game.inSpawnPhase() ||
      !myPlayer.isAlive()
    ) {
      return null;
    }
    if (this.allDisabled) {
      return null;
    }
    // The onboarding tutorial's one build is the atom bomb, fired from the
    // nation's silo once captured.
    if (
      this.tutorialMode &&
      myPlayer.units(UnitType.MissileSilo).length === 0
    ) {
      return null;
    }
    const needs = this.needs;
    if (this.isDock()) return this.renderDock(needs);
    // A row in the bottom panel: below the control panel from lg up, above
    // it on landscape phones (index.html orders it), spread over the panel's
    // width there. Below lg in portrait (side-bar) it is a column on the
    // right edge of the screen, where index.html fixes the host.
    return html`
      <div
        class="unit-display-root relative p-1 w-full lg:px-2 lg:pb-2 lg:pt-0 side-bar:p-0.5 side-bar:w-auto side-bar:rounded-l-lg side-bar:hud-panel
          ${this.moreActionsStart ? "unit-display-more-start" : ""}
          ${this.moreActionsEnd ? "unit-display-more-end" : ""}"
        data-radial-click-through
        @contextmenu=${(event: Event) => event.preventDefault()}
      >
        <div
          class="unit-display-scroll overflow-x-auto overflow-y-hidden overscroll-x-contain touch-none lg:overflow-visible side-bar:overflow-x-hidden side-bar:overflow-y-auto side-bar:overscroll-y-contain side-bar:max-h-[calc(100dvh/var(--hud-zoom,1)-5.5rem)]"
          @scroll=${this.onScroll}
        >
          <div
            class="unit-display-grid grid gap-0.5 lg:gap-1 grid-rows-1 grid-flow-col auto-cols-fr lg:auto-cols-max lg:w-fit lg:mx-auto side-bar:grid-rows-none side-bar:grid-flow-row side-bar:grid-cols-1"
          >
            ${this.renderBarItems(needs)}
          </div>
        </div>
        ${this.renderUnitTooltip(needs)}
      </div>
    `;
  }

  /**
   * Wide screens: the dock (the five categories, always there, the open one
   * marked) and, beside it, the open category's list: each item a row with
   * its icon, its name, and its price or what it waits for. The tutorial
   * shows its one item in the list. The items are the bar's tiles, laid out
   * as rows by styles/da/hud.css, so hover cards, drags and hotkeys work the
   * same.
   */
  private renderDock(needs: BuildNeeds) {
    const keys = Platform.hasKeyboard;
    const open = this.tutorialMode
      ? null
      : (this.uiState.buildCategory ?? null);
    const category = open === null ? null : (BUILD_CATEGORIES[open] ?? null);
    const showList = this.tutorialMode || category !== null;
    return html`
      <div
        class="unit-display-root sov-build ${showList ? "is-open" : ""}"
        data-radial-click-through
        @contextmenu=${(event: Event) => event.preventDefault()}
      >
        ${
          this.tutorialMode
            ? nothing
            : html`<div class="sov-dock" role="toolbar">
                ${BUILD_CATEGORIES.map((c, i) =>
                  this.renderCategoryTile(
                    c,
                    i,
                    keys ? `${i + 1}` : "",
                    i === open,
                  ),
                )}
              </div>`
        }
        ${
          showList
            ? html`<section class="sov-fly">
                <header class="sov-fly-head">
                  ${keyed(
                    open,
                    html`<b
                      >${
                        category !== null
                          ? translateText(`build_category.${category.key}`)
                          : translateText("unit_type.atom_bomb")
                      }</b
                    >`,
                  )}
                  ${
                    category !== null
                      ? html`<button
                          type="button"
                          class="sov-fly-close"
                          aria-label=${translateText("build_menu.back")}
                          title=${keys ? `${translateText("build_menu.back")} (Esc)` : ""}
                          @click=${() => {
                            this.inputHandler.setGhostStructure(
                              null,
                              "GUIclick",
                            );
                            this.openCategory(null);
                          }}
                        >
                          <of-icon name="close" size="10"></of-icon>
                        </button>`
                      : nothing
                  }
                </header>
                <div
                  class="sov-fly-body ${this.moreActionsStart ? "more-above" : ""} ${this.moreActionsEnd ? "more-below" : ""}"
                >
                  <div
                    class="unit-display-scroll sov-fly-scroll"
                    @scroll=${this.onScroll}
                    @animationend=${this.onItemSettled}
                  >
                    <div class="unit-display-grid sov-fly-list">
                      ${
                        // Another category's rows come in as new ones.
                        keyed(open, this.renderBarItems(needs, true))
                      }
                    </div>
                  </div>
                  ${
                    this.rowsBelow > 0
                      ? html`<button
                          type="button"
                          class="sov-fly-more"
                          @click=${this.showRowsBelow}
                        >
                          ${translateText("sovnation.hud.build_more", {
                            n: this.rowsBelow,
                          })}
                          <of-icon name="chevron-right" size="10"></of-icon>
                        </button>`
                      : nothing
                  }
                </div>
                <p class="sov-fly-hint">
                  ${translateText(
                    ITEM_HINTS.get(this.uiState?.ghostStructure ?? null) ??
                      HINTS[category?.key ?? ""] ??
                      "sovnation.hud.build_hint",
                  )}
                </p>
              </section>`
            : nothing
        }
        ${this.renderUnitTooltip(needs)}
      </div>
    `;
  }

  /**
   * The bar's tiles: the five categories, or, inside one, a back tile and
   * its items numbered 1–9. The tutorial shows its one item flat.
   */
  private renderBarItems(needs: BuildNeeds, dock = false) {
    const keys = Platform.hasKeyboard;
    if (this.tutorialMode) {
      return this.renderUnitItem(
        "atom-bomb",
        null,
        UnitType.AtomBomb,
        "atom_bomb",
        keys ? "1" : "",
        needs,
      );
    }
    const open = this.uiState.buildCategory ?? null;
    const category = open === null ? null : BUILD_CATEGORIES[open];
    if (category === undefined || category === null) {
      return BUILD_CATEGORIES.map((c, i) =>
        this.renderCategoryTile(c, i, keys ? `${i + 1}` : ""),
      );
    }
    return html`${category.items.map((item, i) => {
      const hotkey = keys ? `${i + 1}` : "";
      return this.renderUnitItem(
        item.icon,
        item.counted ? (this.counts.get(item.type) ?? 0) : null,
        item.type,
        item.key,
        hotkey,
        needs,
      );
    })}${(category.orders ?? []).map((item, i) =>
      this.renderInfluenceItem(item, keys ? `${i + 1}` : "", needs),
    )}${dock ? nothing : this.renderBackTile(category, keys)}`;
  }

  /** Another panel opens: the list closes, like with its own button. */
  private listenToPanels() {
    foldForOthers(this.eventBus, "build", () => {
      if ((this.uiState.buildCategory ?? null) === null) return;
      this.inputHandler.setGhostStructure(null);
      this.openCategory(null);
    });
  }

  private openCategory(index: number | null) {
    if (index !== (this.uiState.buildCategory ?? null)) {
      drawerCue(index === null ? "close" : "open");
    }
    if (index !== null) this.eventBus?.emit(new PanelOpenedEvent("build"));
    this.uiState.buildCategory = index;
    armOrder(this.uiState, null);
    if (index !== null) this.uiState.operationsOpen = false;
    // Another list starts at its top.
    this.getScroller()?.scrollTo?.({ top: 0, behavior: "instant" });
    this.eventBus?.emit(new BuildBarChangedEvent());
    // Closing, it leaves with the list.
    if (index !== null) ghostLeave(this.querySelector(".unit-display-tooltip"));
    this._hoveredUnitTooltip = null;
    this.hoveredOrder = null;
    this.requestUpdate();
  }

  /** Opens the list `type` is in, with it in hand when it can be bought. */
  private openOn(type: PlayerBuildableUnitType) {
    const index = categoryOf(type);
    if (index < 0 || !this.isUnitDisplayed(type)) return;
    this.openCategory(index);
    this.inputHandler.setGhostStructure(
      this.canBuild(type) ? type : null,
      "GUIclick",
    );
  }

  private renderCategoryTile(
    category: BuildCategory,
    index: number,
    hotkey: string,
    isOpen = false,
  ) {
    const shown =
      category.orders !== undefined ||
      category.items.some((item) => this.isUnitDisplayed(item.type));
    if (!shown) return nothing;
    const name = translateText(`build_category.${category.key}`);
    return html`
      <div
        class="flex flex-col items-center relative unit-display-category ${isOpen ? "is-open" : ""}"
        data-category=${category.key}
        style="--i:${index}"
      >
        <div
          class="${TILE} ${TILE_SELECTION.idle} ${hotkey ? "" : KEYLESS.tile}"
          role="button"
          aria-label=${name}
          aria-pressed=${isOpen}
          @click=${() => {
            // In the dock a second click on the open category folds it.
            if (isOpen) {
              this.inputHandler.setGhostStructure(null, "GUIclick");
              this.openCategory(null);
            } else {
              this.openCategory(index);
            }
          }}
        >
          <div class="${CONTENT} ${hotkey ? COLUMNS.two : COLUMNS.one}">
            <of-icon
              name=${category.icon}
              size="24"
              class="${ICON} text-[rgb(var(--hud-text))]"
            ></of-icon>
            ${
              hotkey
                ? html`<span class="unit-display-hotkey ${HOTKEY}"
                    >${compactKeyLabel(hotkey)}</span
                  >`
                : nothing
            }
          </div>
        </div>
        <span class="unit-display-category-name">${name}</span>
      </div>
    `;
  }

  private renderBackTile(category: BuildCategory, keys: boolean) {
    return html`
      <div
        class="flex flex-col items-center relative unit-display-back"
        data-category-open=${category.key}
      >
        <div
          class="${TILE} ${TILE_SELECTION.idle}"
          role="button"
          aria-label=${translateText("build_menu.back")}
          @click=${() => {
            this.inputHandler.setGhostStructure(null, "GUIclick");
            this.openCategory(null);
          }}
        >
          <div class="${CONTENT} ${keys ? COLUMNS.two : COLUMNS.one}">
            <of-icon
              name=${category.icon}
              size="24"
              class="${ICON} text-[var(--hud-gold)]"
            ></of-icon>
            ${
              keys
                ? html`<span class="unit-display-hotkey ${HOTKEY}">Esc</span>`
                : nothing
            }
          </div>
        </div>
        <span class="unit-display-category-name"
          >${translateText(`build_category.${category.key}`)}</span
        >
      </div>
    `;
  }

  /**
   * Opens the card of the item the pointer came on. With something in hand it
   * is on its way to the map: the items it only crosses stay quiet.
   */
  private hoverItem(open: () => void) {
    this.forgetHover();
    const show = () => {
      this.hoverTimer = null;
      this.cancelTooltipClose();
      open();
      this.requestUpdate();
    };
    if (this.holdsSomething()) {
      this.hoverTimer = setTimeout(show, REST_ON_ITEM_MS);
    } else show();
  }

  private forgetHover() {
    if (this.hoverTimer !== null) clearTimeout(this.hoverTimer);
    this.hoverTimer = null;
  }

  private holdsSomething(): boolean {
    return (
      this.uiState.ghostStructure !== null || armedOrder(this.uiState) !== null
    );
  }

  /** The pointer left the card: on the map with something in hand, it goes. */
  private leaveTooltip() {
    this.overQuantityMenu = false;
    if (!this.holdsSomething()) {
      this.scheduleTooltipClose();
      return;
    }
    this.cancelTooltipClose();
    this.hoveredOrder = null;
    this._hoveredUnitTooltip = null;
    this.requestUpdate();
  }

  private scheduleTooltipClose() {
    this.forgetHover();
    this.cancelTooltipClose();
    this.quantityCloseTimer = setTimeout(() => {
      this.quantityCloseTimer = null;
      if (this.overQuantityMenu) return;
      ghostLeave(this.querySelector(".unit-display-tooltip"));
      this._hoveredUnitTooltip = null;
      this.hoveredOrder = null;
      this.requestUpdate();
    }, 220);
  }

  private cancelTooltipClose() {
    if (this.quantityCloseTimer === null) return;
    clearTimeout(this.quantityCloseTimer);
    this.quantityCloseTimer = null;
  }

  /** Most of `type` the gold buys at once (bulk buying), 0 if none. */
  maxAffordable(
    type: UnitType,
    gold: bigint = this.game.myPlayer()?.gold() ?? 0n,
  ): number {
    if (!isBulkBuyable(type)) return 1;
    const bu = (this.playerBuildables ?? []).find((b) => b.type === type);
    if (bu === undefined) return 0;
    let max = maxBulkAmount(bu, gold);
    if (type === UnitType.AtomBomb) {
      max = Math.min(max, this.game.myPlayer()?.readyMissileCount?.() ?? 0);
    }
    if (type === UnitType.Bomber) max = Math.min(max, this.needs.hangars);
    // An order above the intent's cap would be refused by the server.
    return Math.min(max, MAX_UPGRADE_AMOUNT);
  }

  /** Picks `type` with `amount` to buy at once. */
  private pickQuantity(type: PlayerBuildableUnitType, amount: number) {
    if (this.uiState.ghostStructure !== type) {
      this.inputHandler.setGhostStructure(type, "GUIclick");
    }
    this.uiState.upgradeMultiplier = Math.min(
      MAX_UPGRADE_AMOUNT,
      Math.max(1, amount),
    );
    this.requestUpdate();
  }

  /** The quantity menu of the hovered item: x1, x2, x5, x10 and max. */
  private renderQuantityMenu(type: PlayerBuildableUnitType, gold: bigint) {
    if (!isBulkBuyable(type) || this.isSideBar()) return nothing;
    const bu = (this.playerBuildables ?? []).find((b) => b.type === type);
    if (bu === undefined) return nothing;
    const max = this.maxAffordable(type, gold);
    const steps = [
      ...QUANTITY_STEPS.filter((n) => n < max || n === 1),
      ...(max > 1 ? [max] : []),
    ];
    // One at a time only: its price already stands at the top of the card.
    if (steps.length < 2) return nothing;
    const picked =
      this.uiState.ghostStructure === type ? this.uiState.upgradeMultiplier : 0;
    return html`
      <div class="unit-display-quantity" role="group">
        ${steps.map((n, i) => {
          const isMax = i === steps.length - 1 && n === max && max > 1;
          const price = bulkCost(bu, n);
          return html`<button
            type="button"
            class="unit-display-qty ${picked === n ? "is-picked" : ""}"
            ?disabled=${n > max}
            @mousedown=${(e: Event) => e.preventDefault()}
            @click=${() => this.pickQuantity(type, n)}
          >
            <span class="qty-n"
              >${
                isMax ? `${translateText("build_menu.max")} ×${n}` : `×${n}`
              }</span
            >
            <span class="qty-price"
              ><of-icon name="gold" size="11"></of-icon>${renderNumber(
                price,
              )}</span
            >
          </button>`;
        })}
      </div>
      <div class="unit-display-qty-hint">
        ${translateText("build_menu.quantity_hint")}
      </div>
    `;
  }

  private getHotkey(action: string, defaultCode: string): string {
    // Without a keyboard the hotkeys cannot be used, so don't resolve them
    // (or the keyboard layout behind them) and don't show them.
    if (!Platform.hasKeyboard) return "";
    return resolveKeybindLabel(
      this.keybinds[action],
      defaultCode,
      this.keyboardLayout.map,
    );
  }

  private renderUnitItem(
    icon: OfIconName,
    number: number | null,
    unitType: PlayerBuildableUnitType,
    structureKey: string,
    hotkey: string,
    needs: BuildNeeds,
  ) {
    if (!this.isUnitDisplayed(unitType)) {
      return html``;
    }
    const selected = this.uiState.ghostStructure === unitType;
    const state = this.buildState(unitType, needs);
    const name = translateText("unit_type." + structureKey);
    const highlighted = this.tutorialHighlight === unitType;
    const price = this.cost(unitType);
    // The label stands in for what the tile holds, so the count goes in it.
    const label = [
      name,
      ...(number !== null && state !== "locked" ? [renderNumber(number)] : []),
      ...(state === "ready"
        ? []
        : [this.unbuildableReason(unitType, state, needs)]),
    ].join(", ");

    const dock = this.isDock();
    return html`
      <div
        class="flex flex-col items-center relative"
        data-unit=${structureKey}
        data-build-state=${state}
        style="--afford:${affordShare(needs.gold, price, state)}"
        @mouseenter=${(event: MouseEvent) => {
          const element = event.currentTarget as HTMLElement;
          this.hoverItem(() => {
            this.hoveredOrder = null;
            this._hoveredUnitTooltip = {
              unitType,
              structureKey,
              hotkey,
              element,
            };
          });
        }}
        @mouseleave=${() => this.scheduleTooltipClose()}
        @pointerdown=${(event: PointerEvent) => {
          this.startPeek(event, unitType, structureKey, hotkey);
          this.armPlaceDrag(event, unitType);
        }}
      >
        <div
          class="${TILE} ${TILE_SELECTION[selected ? "selected" : "idle"]} ${
            hotkey ? "" : KEYLESS.tile
          } ${highlighted ? "tutorial-highlight" : ""}"
          role="button"
          aria-label=${label}
          aria-pressed=${selected}
          aria-disabled=${!selected && state !== "ready"}
          data-build-state=${state}
          style="--afford:${affordShare(needs.gold, price, state)}"
          @click=${(event: Event) =>
            this.onUnitClick(event, unitType, selected)}
          @pointerenter=${(event: PointerEvent) =>
            this.onUnitPointerEnter(event, unitType)}
          @pointerleave=${(event: PointerEvent) =>
            this.onUnitPointerLeave(event)}
        >
          <div
            class="${CONTENT} ${
              hotkey || state === "locked"
                ? COLUMNS.two
                : number === null
                  ? COLUMNS.one
                  : COLUMNS.countOnly
            }"
          >
            <of-icon
              name=${icon}
              size="24"
              class="${ICON} ${ICON_STATE[state]} ${
                hotkey
                  ? `${ICON_KEYED} ${state === "locked" ? ICON_CROWDED : ""}`
                  : KEYLESS[state === "locked" ? "locked" : "open"]
              }"
            ></of-icon>
            ${
              hotkey
                ? html`<span
                    class="unit-display-hotkey ${HOTKEY} ${
                      state === "locked" ? HOTKEY_LOCKED : ""
                    }"
                    >${compactKeyLabel(hotkey)}</span
                  >`
                : nothing
            }
            ${
              number !== null && state !== "locked"
                ? keyed(
                    number,
                    html`<span
                      data-unit-count
                      ?data-empty=${number === 0}
                      class="${COUNT} ${ICON_STATE[state]} ${
                        number === 0 ? COUNT_EMPTY : ""
                      }"
                      >${renderNumber(number)}</span
                    >`,
                  )
                : nothing
            }
            ${
              state === "locked"
                ? html`<of-icon
                    name="lock"
                    size="12"
                    data-unit-lock
                    class=${LOCK}
                  ></of-icon>`
                : nothing
            }
          </div>
        </div>
        <span class="unit-display-name" data-build-state=${state}
          >${dock ? name : this.shortName(structureKey, name)}</span
        >
        ${
          dock
            ? html`<span class="unit-display-desc"
                >${buildFact(
                  this.game,
                  this.game.myPlayer(),
                  unitType,
                  structureKey,
                )}</span
              >`
            : nothing
        }
        ${
          state === "locked"
            ? html`<span class="unit-display-lock-note"
                >${this.lockNote(unitType, needs)}</span
              >`
            : price === 0n
              ? nothing
              : html`<span class="unit-display-price" data-build-state=${state}
                  ><of-icon name="gold" size="10"></of-icon>${renderNumber(
                    price,
                  )}</span
                >`
        }
      </div>
    `;
  }

  // ------------------------------------------------------------- Influence

  /** What the open Influence list shows, to compare between ticks. */
  private drawnInfluences(me: PlayerView): string {
    const lines = INFLUENCE_KINDS.map((kind) => {
      const s = influenceStatus(this.game, me, kind);
      return `${s.state} ${s.block} ${s.seconds} ${s.price}`;
    });
    // What I ordered counts its seconds down in the line of its kind.
    const own = me.influence()?.own.length ?? 0;
    const second = own > 0 ? Math.floor(this.game.ticks() / 10) : 0;
    return `${lines.join()} ${own} ${second}`;
  }

  /**
   * An Influence of the list. The same two digits again put more gold on the
   * bounty in hand, as they buy one more of a building.
   */
  private pickInfluence(kind: InfluenceKind) {
    const me = this.game?.myPlayer();
    if (!me || !me.isAlive()) return;
    const ui = this.uiState;
    if (ui.strikeArmed === kind) {
      if (kind === "bounty") ui.bountyGold = nextBountySum(me, ui);
      this.eventBus.emit(new BuildBarChangedEvent());
      return;
    }
    const status = influenceStatus(this.game, me, kind);
    if (status.state !== "ready") {
      showRefusal(statusReason(this.game, me, status));
      return;
    }
    this.inputHandler.setGhostStructure(null);
    playCue("order/aim");
    armInfluence({ ui, eventBus: this.eventBus }, kind);
  }

  private renderInfluenceItem(
    item: InfluenceItem,
    hotkey: string,
    needs: BuildNeeds,
  ) {
    const me = this.game.myPlayer();
    if (me === null) return nothing;
    const { kind } = item;
    const status = influenceStatus(this.game, me, kind);
    const { state } = status;
    const selected = this.uiState.strikeArmed === kind;
    const name = translateText(`influence.name.${kind}`);
    const dock = this.isDock();
    const afford = `--afford:${affordShare(needs.gold, BigInt(status.price), state)}`;
    const reason =
      state === "ready" ? "" : refusalText(statusReason(this.game, me, status));
    return html`
      <div
        class="flex flex-col items-center relative"
        data-influence=${kind}
        data-build-state=${state}
        style=${afford}
        @mouseenter=${(event: MouseEvent) => {
          const element = event.currentTarget as HTMLElement;
          this.hoverItem(() => {
            this._hoveredUnitTooltip = null;
            this.hoveredOrder = { item, hotkey, element };
          });
        }}
        @mouseleave=${() => this.scheduleTooltipClose()}
      >
        <div
          class="${TILE} ${TILE_SELECTION[selected ? "selected" : "idle"]} ${
            hotkey ? "" : KEYLESS.tile
          }"
          role="button"
          aria-label=${reason === "" ? name : `${name}, ${reason}`}
          aria-pressed=${selected}
          aria-disabled=${!selected && state !== "ready"}
          data-build-state=${state}
          style=${afford}
          @click=${() => {
            if (selected) {
              armOrder(this.uiState, null);
              this.eventBus.emit(new BuildBarChangedEvent());
            } else {
              this.pickInfluence(kind);
            }
          }}
        >
          <div
            class="${CONTENT} ${
              hotkey || state === "locked" ? COLUMNS.two : COLUMNS.one
            }"
          >
            <of-icon
              name=${item.icon}
              size="24"
              class="${ICON} ${ICON_STATE[state]} ${
                hotkey
                  ? `${ICON_KEYED} ${state === "locked" ? ICON_CROWDED : ""}`
                  : KEYLESS[state === "locked" ? "locked" : "open"]
              }"
            ></of-icon>
            ${
              hotkey
                ? html`<span
                    class="unit-display-hotkey ${HOTKEY} ${
                      state === "locked" ? HOTKEY_LOCKED : ""
                    }"
                    >${compactKeyLabel(hotkey)}</span
                  >`
                : nothing
            }
            ${
              state === "locked"
                ? html`<of-icon
                    name="lock"
                    size="12"
                    data-unit-lock
                    class=${LOCK}
                  ></of-icon>`
                : nothing
            }
          </div>
        </div>
        <span class="unit-display-name" data-build-state=${state}
          >${dock ? name : translateText(`influence.brief.${kind}`)}</span
        >
        ${
          dock
            ? html`<span class="unit-display-desc"
                >${influenceFact(this.game, me, kind)}</span
              >`
            : nothing
        }
        ${
          state === "locked"
            ? html`<span class="unit-display-lock-note"
                >${statusNote(status)}</span
              >`
            : html`<span class="unit-display-price" data-build-state=${state}
                ><of-icon name="gold" size="10"></of-icon>${priceText(
                  status,
                )}</span
              >`
        }
      </div>
    `;
  }

  private renderInfluenceTooltip() {
    const hovered = this.hoveredOrder;
    const me = this.game.myPlayer();
    if (hovered === null || me === null) return nothing;
    if (!hovered.element.isConnected) return nothing;
    const { kind } = hovered.item;
    const { left, top, placement } = this.tooltipPlace(hovered.element);
    const status = influenceStatus(this.game, me, kind);
    return html`
      <div
        class="unit-display-tooltip hidden pointer-fine:block pointer-events-none absolute ${placement} w-max break-words hud-modal z-[100]"
        style=${`left: ${left}px; top: ${top}px;`}
      >
        <div class="unit-tip-head">
          <b>${translateText(`influence.name.${kind}`)}</b>
          ${hovered.hotkey ? html`<kbd class="da-key">${hovered.hotkey}</kbd>` : nothing}
        </div>
        <div class="unit-tip-desc">
          ${translateText(`influence.desc.${kind}`, {
            seconds: INFLUENCE_TICKS[kind] / 10,
          })}
        </div>
        ${
          status.state === "ready"
            ? nothing
            : html`<div
                class="unit-tip-reason ${REASON_STATE[status.state]}"
                ?data-short=${status.state === "poor"}
              >
                <of-icon
                  name=${status.state === "locked" ? "lock" : "warning"}
                  size="13"
                ></of-icon>
                <span>${refusalText(statusReason(this.game, me, status))}</span>
              </div>`
        }
        <div class="unit-display-qty-hint">
          ${translateText(
            isOwnInfluence(kind) ? "influence.seen_own" : "influence.unseen",
          )}
        </div>
      </div>
    `;
  }

  /** The few letters under a tile that say what it builds. */
  private shortName(structureKey: string, name: string): string {
    const key = "unit_short." + structureKey;
    const short = translateText(key);
    return short === key ? name : short;
  }

  /**
   * Under a locked tile, what opens it, in two words: when the endgame
   * starts, or the building it needs. The tooltip has the whole sentence.
   */
  private lockNote(item: UnitType, needs: BuildNeeds): string {
    if (this.game?.config().isUnitDisabled(item)) return "";
    if (this.endgameLocked(item, needs)) {
      return translateText("build_menu.opens_short", {
        time: renderClock(this.opensAt(item)),
      });
    }
    if (isResourceType(item))
      return translateText("build_fact.no_region_short");
    switch (this.missingBase(item, needs)) {
      case "port":
        return translateText("build_menu.needs_port_short");
      case "airport":
        return translateText("build_menu.needs_airport_short");
      case "missile_silo":
        return translateText("build_menu.needs_silo_short");
      case null:
        return translateText("build_menu.hangars_full_short");
    }
  }

  private onUnitClick(
    event: Event,
    unitType: PlayerBuildableUnitType,
    selected: boolean,
  ) {
    const item = (event.currentTarget as HTMLElement).closest(
      ".unit-display-grid > div",
    );
    const fromTouch = this.isTouchClick(event, item);
    // A press that turned into a peek shows the details instead of
    // selecting the unit
    if (this.suppressNextClick || this.suppressReleaseClick) {
      this.suppressNextClick = false;
      this.suppressReleaseClick = false;
      return;
    }
    const state = this.buildState(unitType);
    if (selected) {
      this.inputHandler.setGhostStructure(null, "GUIclick");
    } else if (state === "ready") {
      this.inputHandler.setGhostStructure(unitType, "GUIclick");
      if (fromTouch) {
        this.eventBus?.emit(new TouchGhostPlacementSelectEvent());
        this.eventBus?.emit(
          new ToggleStructureEvent(highlightTypesForUnit(unitType)),
        );
      }
    } else {
      showRefusal({ key: "", text: this.unbuildableReason(unitType, state) });
      if (fromTouch) {
        // A tap has no hover to fall back to: show the selected unit's.
        const selectedGhost = this.uiState.ghostStructure;
        this.eventBus?.emit(
          new ToggleStructureEvent(
            selectedGhost === null
              ? null
              : highlightTypesForUnit(selectedGhost),
          ),
        );
      }
    }
    this.requestUpdate();
  }

  private onUnitPointerEnter(
    event: PointerEvent,
    unitType: PlayerBuildableUnitType,
  ) {
    if (event.pointerType === "touch") return;
    this.eventBus?.emit(
      new ToggleStructureEvent(highlightTypesForUnit(unitType)),
    );
  }

  private onUnitPointerLeave(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    this.eventBus?.emit(new ToggleStructureEvent(null));
  }

  /** Where the card of the item `element` goes, in the bar's coordinates. */
  private tooltipPlace(element: HTMLElement) {
    // Measured at render time so the tooltip follows the item when the bar
    // scrolls or the layout changes, instead of staying where it was hovered.
    const root = this.querySelector<HTMLElement>(".unit-display-root");
    const itemBounds = element.getBoundingClientRect();
    const rootBounds = root?.getBoundingClientRect();
    // The bounds are on screen; left and top are in the HUD's zoomed pixels.
    const zoom = root?.currentCSSZoom ?? 1;
    const sideBar = this.isSideBar();
    let left: number;
    let top: number;
    let placement: string;
    if (this.isDock()) {
      // Right of the list, centred on the row.
      const list = this.querySelector<HTMLElement>(".sov-fly");
      const edge = list?.getBoundingClientRect().right ?? itemBounds.right;
      left = (edge - (rootBounds?.left ?? 0)) / zoom + 12;
      top =
        (itemBounds.top + itemBounds.height / 2 - (rootBounds?.top ?? 0)) /
        zoom;
      placement = "max-w-[18rem]";
      this._tooltipCenter = top;
    } else if (sideBar) {
      // Left of the item, centred on it, so it doesn't cover the bar.
      left = (itemBounds.left - (rootBounds?.left ?? 0)) / zoom - 6;
      top =
        (itemBounds.top + itemBounds.height / 2 - (rootBounds?.top ?? 0)) /
        zoom;
      placement =
        "-translate-x-full -translate-y-1/2 max-w-[min(16rem,100vw/var(--hud-zoom,1)_-_5rem)]";
      this._tooltipCenter = top;
    } else {
      left =
        (itemBounds.left + itemBounds.width / 2 - (rootBounds?.left ?? 0)) /
        zoom;
      top = (itemBounds.top - (rootBounds?.top ?? 0)) / zoom - 4;
      placement =
        "-translate-x-1/2 -translate-y-full max-w-[min(100%_-_1rem,100vw/var(--hud-zoom,1)_-_1rem)]";
      this._tooltipCenter = left;
    }
    return { left, top, placement };
  }

  private renderUnitTooltip(needs: BuildNeeds) {
    if (this.hoveredOrder !== null && this._peekedUnitTooltip === null) {
      return this.renderInfluenceTooltip();
    }
    // A peek wins over a hover: it is the one the player asked for by
    // holding the button.
    const peek = this._peekedUnitTooltip;
    const tooltip = peek ?? this._hoveredUnitTooltip;
    if (!tooltip) return nothing;
    // The item can go away (a unit gets disabled) while it is hovered.
    if (!tooltip.element.isConnected) return nothing;
    const state = this.buildState(tooltip.unitType, needs);
    const displayHotkey = tooltip.hotkey
      .replace("Digit", "")
      .replace("Key", "")
      .toUpperCase();
    const { left, top, placement } = this.tooltipPlace(tooltip.element);

    return html`
      <div
        class="unit-display-tooltip ${peek ? "block pointer-events-none" : "hidden pointer-fine:block"} absolute ${placement} w-max break-words hud-modal z-[100]"
        style=${`left: ${left}px; top: ${top}px;`}
        @mouseenter=${() => {
          this.overQuantityMenu = true;
          this.cancelTooltipClose();
        }}
        @mouseleave=${() => this.leaveTooltip()}
      >
        <div class="unit-tip-head">
          <b>${translateText("unit_type." + tooltip.structureKey)}</b>
          ${displayHotkey ? html`<kbd class="da-key">${displayHotkey}</kbd>` : nothing}
          <span
            class="unit-tip-price ${DETAILS_PRICE[state]}"
            ?data-short=${state === "poor"}
          >
            <of-icon name="gold" size="13"></of-icon>
            ${renderNumber(this.cost(tooltip.unitType))}
          </span>
        </div>
        <div class="unit-tip-desc">
          ${translateText("build_menu.desc." + tooltip.structureKey)}
        </div>
        ${
          isResourceType(tooltip.unitType)
            ? html`<div class="unit-display-qty-hint">
                ${translateText("build_menu.regions_hint")}
              </div>`
            : nothing
        }
        ${
          tooltip.unitType === UnitType.Warship && Platform.hasKeyboard
            ? html`<div class="unit-display-qty-hint">
                ⇧ ${translateText("build_menu.warship_shift_hint")}
              </div>`
            : null
        }
        ${
          state === "ready"
            ? nothing
            : html`<div
                class="unit-tip-reason ${REASON_STATE[state]}"
                ?data-short=${state === "poor"}
              >
                <of-icon
                  name=${state === "locked" ? "lock" : "warning"}
                  size="13"
                ></of-icon>
                <span
                  >${this.unbuildableReason(
                    tooltip.unitType,
                    state,
                    needs,
                  )}</span
                >
              </div>`
        }
        ${
          // Nothing to buy in bulk while it can't be built at all.
          peek || state === "locked"
            ? nothing
            : this.renderQuantityMenu(tooltip.unitType, needs.gold)
        }
      </div>
    `;
  }
}
