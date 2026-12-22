import { Cell } from "@sovnation/engine-api/game/GameTypes";
import { EventBus, GameEvent } from "@sovnation/shared/EventBus";
import {
  CenterCameraEvent,
  DragEvent,
  ZOOM_DELTA_DIVISOR,
  ZoomEvent,
} from "./InputHandler";
import {
  type FlatCamera,
  GlobeMotion,
  type GlobePose,
} from "./render/gl/globe/GlobeMotion";
import { prefersReducedMotion } from "./utilities/ReducedMotion";
import { GameView, PlayerView, UnitView } from "./view";

export class GoToPlayerEvent implements GameEvent {
  constructor(
    public player: PlayerView,
    public zoom?: number,
  ) {}
}

export class GoToPositionEvent implements GameEvent {
  constructor(
    public x: number,
    public y: number,
  ) {}
}

export class GoToUnitEvent implements GameEvent {
  constructor(public unit: UnitView) {}
}

/** The map starts to curl up into the globe, or to unroll out of it, for as
 *  long as GlobeMotion says; not sent when it changes at once. */
export class GlobeChangeEvent implements GameEvent {
  constructor(public readonly to: "globe" | "map") {}
}

export const GOTO_INTERVAL_MS = 16;
export const CAMERA_MAX_SPEED = 15;
export const CAMERA_SMOOTHING = 0.03;

/** The farthest the flat map goes, as a share of the zoom it all fits at. */
const FARTHEST = 0.92;
/** How hard the wheel must push past an end to change view: less than one
 *  notch of a mouse, more than the last breath of a trackpad's swipe. */
const PUSH = 60;
/** A push is forgotten after this long without the wheel, ms. */
const PUSH_FORGOTTEN_MS = 350;
/** How close a dive lands: over the open sea, and on a country, which then
 *  takes that share of the view. */
const DIVE_ZOOM = 2.6;
const COUNTRY_SHARE = 0.42;
const CLOSEST_DIVE = 4;

export class TransformHandler {
  public scale: number = 1.8;
  private _boundingRect: DOMRect;
  public offsetX: number = -350;
  public offsetY: number = -200;
  private lastGoToCallTime: number | null = null;

  private target: Cell | null;
  private targetScale: number | null = null;
  private intervalID: NodeJS.Timeout | null = null;
  private changed = false;
  /** The Earth seen from space; null where the map isn't the whole Earth. */
  private globe: GlobeMotion | null = null;
  private pushed = 0;
  private pushedAt = 0;

  constructor(
    private game: GameView,
    private eventBus: EventBus,
    private canvas: HTMLElement,
  ) {
    this._boundingRect = this.canvas.getBoundingClientRect();
    this.eventBus.on(ZoomEvent, (e) => this.onZoom(e));
    this.eventBus.on(DragEvent, (e) => this.onMove(e));
    this.eventBus.on(GoToPlayerEvent, (e) => this.onGoToPlayer(e));
    this.eventBus.on(GoToPositionEvent, (e) => this.onGoToPosition(e));
    this.eventBus.on(GoToUnitEvent, (e) => this.onGoToUnit(e));
    this.eventBus.on(CenterCameraEvent, () => this.centerCamera());
  }

  public updateCanvasBoundingRect() {
    this._boundingRect = this.canvas.getBoundingClientRect();
  }

  /**
   * Re-measures the canvas whenever its size changes. The window's resize
   * event isn't enough: on an iPhone rotation it can fire before layout, which
   * left the old orientation's size and stopped panning short of the map's
   * edge in landscape.
   */
  public observeCanvasSize(): ResizeObserver {
    const observer = new ResizeObserver(() => this.updateCanvasBoundingRect());
    observer.observe(this.canvas);
    return observer;
  }

  boundingRect(): DOMRect {
    return this._boundingRect;
  }

  width(): number {
    return this.boundingRect().width;
  }
  hasChanged(): boolean {
    return this.changed;
  }
  resetChanged() {
    this.changed = false;
  }

  handleTransform(context: CanvasRenderingContext2D) {
    // Disable image smoothing for pixelated effect
    context.imageSmoothingEnabled = false;

    // Apply zoom and pan
    context.setTransform(
      this.scale,
      0,
      0,
      this.scale,
      this.game.width() / 2 - this.offsetX * this.scale,
      this.game.height() / 2 - this.offsetY * this.scale,
    );
  }

  worldToCanvasCoordinates(cell: Cell): { x: number; y: number } {
    if (this.onGlobe()) {
      const at = this.globe!.locate(cell.x, cell.y, performance.now());
      if (at === null) return { x: -1e5, y: -1e5 };
      if (at.front) return { x: at.x, y: at.y };
      // The far side of the world is nowhere on screen, but still that way.
      const { width, height } = this.boundingRect();
      const dx = at.x - width / 2;
      const dy = at.y - height / 2;
      const away = 1e5 / Math.max(1, Math.hypot(dx, dy));
      return { x: (dx || 1) * away, y: dy * away };
    }
    // Step 1: Convert from Cell coordinates to game coordinates
    // (reverse of Math.floor operation - we'll use the exact values)
    const gameX = cell.x;
    const gameY = cell.y;

    // Step 2: Reverse the game center offset calculation
    // Original: gameX = centerX + this.game.width() / 2
    // Therefore: centerX = gameX - this.game.width() / 2
    const centerX = gameX - this.game.width() / 2;
    const centerY = gameY - this.game.height() / 2;

    // Step 3: Reverse the world point calculation
    // Original: centerX = (canvasX - this.game.width() / 2) / this.scale + this.offsetX
    // Therefore: canvasX = (centerX - this.offsetX) * this.scale + this.game.width() / 2
    const canvasX =
      (centerX - this.offsetX) * this.scale + this.game.width() / 2;
    const canvasY =
      (centerY - this.offsetY) * this.scale + this.game.height() / 2;

    return { x: canvasX, y: canvasY };
  }

  worldToScreenCoordinates(cell: Cell): { x: number; y: number } {
    // Step 1-3: Convert world coordinates to canvas coordinates in worldToCanvasCoordinates
    // Step 4 only where needed: Convert canvas coordinates back to screen coordinates
    const canvasCoords = this.worldToCanvasCoordinates(cell);
    return this.canvasToScreenCoordinates(canvasCoords.x, canvasCoords.y);
  }

  screenToWorldCoordinates(screenX: number, screenY: number): Cell {
    const f = this.screenToWorldCoordinatesFloat(screenX, screenY);
    return new Cell(Math.floor(f.x), Math.floor(f.y));
  }

  /**
   * Like screenToWorldCoordinates but returns sub-tile precision. On the
   * globe, a point beside the ball is out of the map.
   */
  screenToWorldCoordinatesFloat(
    screenX: number,
    screenY: number,
  ): { x: number; y: number } {
    const canvasCoords = this.screenToCanvasCoordinates(screenX, screenY);
    if (this.onGlobe()) {
      const { x, y } = canvasCoords;
      const at = this.globe!.pick(x, y, performance.now());
      if (at === null) return { x: -1, y: -1 };
      return { x: at.u * this.game.width(), y: at.v * this.game.height() };
    }
    const gameX =
      (canvasCoords.x - this.game.width() / 2) / this.scale +
      this.offsetX +
      this.game.width() / 2;
    const gameY =
      (canvasCoords.y - this.game.height() / 2) / this.scale +
      this.offsetY +
      this.game.height() / 2;
    return { x: gameX, y: gameY };
  }

  canvasToScreenCoordinates(
    canvasX: number,
    canvasY: number,
  ): { x: number; y: number } {
    const canvasRect = this.boundingRect();
    return {
      x: canvasX + canvasRect.left,
      y: canvasY + canvasRect.top,
    };
  }

  screenToCanvasCoordinates(
    screenX: number,
    screenY: number,
  ): { x: number; y: number } {
    const canvasRect = this.boundingRect();
    return { x: screenX - canvasRect.left, y: screenY - canvasRect.top };
  }

  screenBoundingRect(): [Cell, Cell] {
    if (this.onGlobe()) {
      return [new Cell(0, 0), new Cell(this.game.width(), this.game.height())];
    }
    const canvasRect = this.boundingRect();
    const canvasWidth = canvasRect.width;
    const canvasHeight = canvasRect.height;

    const LeftX = -this.game.width() / 2 / this.scale + this.offsetX;
    const TopY = -this.game.height() / 2 / this.scale + this.offsetY;

    const gameLeftX = LeftX + this.game.width() / 2;
    const gameTopY = TopY + this.game.height() / 2;

    const rightX =
      (canvasWidth - this.game.width() / 2) / this.scale + this.offsetX;
    const bottomY =
      (canvasHeight - this.game.height() / 2) / this.scale + this.offsetY;

    const gameRightX = rightX + this.game.width() / 2;
    const gameBottomY = bottomY + this.game.height() / 2;

    return [
      new Cell(Math.floor(gameLeftX), Math.floor(gameTopY)),
      new Cell(Math.floor(gameRightX), Math.floor(gameBottomY)),
    ];
  }

  isOnScreen(cell: Cell): boolean {
    const [topLeft, bottomRight] = this.screenBoundingRect();
    return (
      cell.x > topLeft.x &&
      cell.x < bottomRight.x &&
      cell.y > topLeft.y &&
      cell.y < bottomRight.y
    );
  }

  screenCenter(): { screenX: number; screenY: number } {
    const [upperLeft, bottomRight] = this.screenBoundingRect();
    return {
      screenX: upperLeft.x + Math.floor((bottomRight.x - upperLeft.x) / 2),
      screenY: upperLeft.y + Math.floor((bottomRight.y - upperLeft.y) / 2),
    };
  }

  onGoToPlayer(event: GoToPlayerEvent) {
    this.clearTarget();
    const nameLocation = event.player.nameLocation();
    if (!nameLocation) {
      return;
    }
    if (this.onGlobe()) {
      this.diveOnto(event.player, event.zoom);
      return;
    }
    this.target = new Cell(nameLocation.x, nameLocation.y);
    this.targetScale = event.zoom ?? null;
    this.intervalID = setInterval(() => this.goTo(), GOTO_INTERVAL_MS);
  }

  onGoToPosition(event: GoToPositionEvent) {
    this.clearTarget();
    if (this.dive(event.x, event.y)) return;
    this.target = new Cell(event.x, event.y);
    this.intervalID = setInterval(() => this.goTo(), GOTO_INTERVAL_MS);
  }

  onGoToUnit(event: GoToUnitEvent) {
    this.clearTarget();
    const x = this.game.x(event.unit.lastTile());
    const y = this.game.y(event.unit.lastTile());
    if (this.dive(x, y)) return;
    this.target = new Cell(x, y);
    this.intervalID = setInterval(() => this.goTo(), GOTO_INTERVAL_MS);
  }

  centerCamera() {
    this.clearTarget();
    const player = this.game.myPlayer();
    const nameLocation = player?.nameLocation();
    if (!player || !nameLocation) return;
    if (this.onGlobe()) {
      this.diveOnto(player);
      return;
    }
    this.target = new Cell(nameLocation.x, nameLocation.y);
    this.intervalID = setInterval(() => this.goTo(), GOTO_INTERVAL_MS);
  }

  private goTo() {
    const { screenX, screenY } = this.screenCenter();

    if (this.target === null) {
      throw new Error("null target");
    }
    const positionClose =
      Math.abs(this.target.x - screenX) + Math.abs(this.target.y - screenY) < 2;
    const scaleClose =
      this.targetScale === null ||
      Math.abs(this.scale - this.targetScale) < 0.01;
    if (positionClose && scaleClose) {
      this.clearTarget();
      return;
    }

    let dt: number;
    const now = window.performance.now();
    if (this.lastGoToCallTime === null) {
      dt = GOTO_INTERVAL_MS;
    } else {
      dt = now - this.lastGoToCallTime;
    }
    this.lastGoToCallTime = now;

    const r = 1 - Math.pow(CAMERA_SMOOTHING, dt / 1000);

    this.offsetX += Math.max(
      Math.min((this.target.x - screenX) * r, CAMERA_MAX_SPEED),
      -CAMERA_MAX_SPEED,
    );
    this.offsetY += Math.max(
      Math.min((this.target.y - screenY) * r, CAMERA_MAX_SPEED),
      -CAMERA_MAX_SPEED,
    );

    if (this.targetScale !== null) {
      const oldScale = this.scale;
      const zoomSmoothing = 0.7;
      const zoomR = 1 - Math.pow(zoomSmoothing, dt / 1000);
      const diff = this.targetScale - this.scale;
      const smoothStep = diff * zoomR;
      const minStep =
        Math.sign(diff) * Math.min(Math.abs(diff), (6.0 * dt) / 1000);
      this.scale +=
        Math.abs(smoothStep) >= Math.abs(minStep) ? smoothStep : minStep;
      // Keep screen center pinned as scale changes: (canvasSize - mapSize) / (2 * scale)
      // shifts the apparent center when canvas != map dimensions (always on mobile).
      const { width: canvasWidth, height: canvasHeight } = this.boundingRect();
      this.offsetX +=
        (canvasWidth - this.game.width()) *
        (1 / (2 * oldScale) - 1 / (2 * this.scale));
      this.offsetY +=
        (canvasHeight - this.game.height()) *
        (1 / (2 * oldScale) - 1 / (2 * this.scale));
    }

    this.changed = true;
  }

  onZoom(event: ZoomEvent) {
    this.clearTarget();
    if (this.onGlobe()) {
      if (event.delta < 0 && this.pushing(event.delta)) {
        this.diveUnder(event.x, event.y);
      }
      return;
    }
    const oldScale = this.scale;
    const zoomFactor = 1 + event.delta / ZOOM_DELTA_DIVISOR;
    this.scale /= zoomFactor;

    // Clamp the scale to prevent extreme zooming
    const farthest = this.minScale();
    if (this.scale < farthest) {
      // The whole flat map is in view: past it, the Earth seen from space.
      if (oldScale <= farthest * 1.001 && this.pushing(event.delta)) {
        this.scale = oldScale;
        this.riseToGlobe();
        return;
      }
      this.scale = farthest;
    }
    this.scale = Math.min(20, this.scale);

    const canvasCoords = this.screenToCanvasCoordinates(event.x, event.y);

    // Calculate the world point we want to zoom towards
    const zoomPointX =
      (canvasCoords.x - this.game.width() / 2) / oldScale + this.offsetX;
    const zoomPointY =
      (canvasCoords.y - this.game.height() / 2) / oldScale + this.offsetY;

    // Adjust the offset
    this.offsetX =
      zoomPointX - (canvasCoords.x - this.game.width() / 2) / this.scale;
    this.offsetY =
      zoomPointY - (canvasCoords.y - this.game.height() / 2) / this.scale;
    this.clampOffsets();
    this.changed = true;
  }

  private minScale(): number {
    const { width, height } = this.boundingRect();
    const all = Math.min(
      width / this.game.width(),
      height / this.game.height(),
    );
    const farthest = all * FARTHEST;
    return this.globe === null ? Math.min(0.2, farthest) : farthest;
  }

  // ------------------------------------------------------------- the globe

  /** Lets the player see this map as a globe (it is the whole Earth). */
  enableGlobe(): void {
    this.globe ??= new GlobeMotion();
  }

  /** Whether the globe shows, whole or on its way. */
  onGlobe(): boolean {
    return this.globe !== null && this.globe.active;
  }

  /** What to draw of it now, in CSS pixels; null for the flat map alone. */
  globePose(): GlobePose | null {
    if (!this.onGlobe()) return null;
    this.shareRoom();
    this.changed = true;
    return this.globe!.pose(performance.now());
  }

  private shareRoom(): void {
    const { width, height } = this.boundingRect();
    this.globe?.setRoom({
      viewW: width,
      viewH: height,
      mapW: this.game.width(),
      mapH: this.game.height(),
    });
  }

  /** Whether the wheel has pushed hard enough, that way, to change view. */
  private pushing(delta: number): boolean {
    if (this.globe === null) return false;
    const now = performance.now();
    if (
      now - this.pushedAt > PUSH_FORGOTTEN_MS ||
      Math.sign(delta) !== Math.sign(this.pushed)
    ) {
      this.pushed = 0;
    }
    this.pushedAt = now;
    this.pushed += delta;
    if (Math.abs(this.pushed) < PUSH) return false;
    this.pushed = 0;
    return true;
  }

  /** Whether this map can be seen as a globe. */
  hasGlobe(): boolean {
    return this.globe !== null;
  }

  /** Up from the flat map to the globe. */
  riseToGlobe(): void {
    if (this.globe === null || this.globe.active) return;
    this.shareRoom();
    const flat = this.flatCamera();
    const home = this.game.myPlayer()?.nameLocation() ?? flat;
    const now = performance.now();
    if (prefersReducedMotion()) this.globe.appear(home, now);
    else {
      this.globe.enter(flat, home, now);
      this.eventBus.emit(new GlobeChangeEvent("globe"));
    }
    this.changed = true;
  }

  /** The flat map as it stands: the tile in the middle, and the zoom. */
  flatCamera(): FlatCamera {
    const { width, height } = this.boundingRect();
    const mapW = this.game.width();
    const mapH = this.game.height();
    return {
      x: this.offsetX + mapW / 2 + (width - mapW) / (2 * this.scale),
      y: this.offsetY + mapH / 2 + (height - mapH) / (2 * this.scale),
      zoom: this.scale,
    };
  }

  /**
   * From the globe down onto a tile; true when that is where we were. The
   * flat map is put in its place at once, under the ball.
   */
  dive(x: number, y: number, zoom?: number): boolean {
    if (this.globe === null || !this.globe.active) return false;
    if (this.globe.phase === "leaving") return true;
    this.shareRoom();
    const globe = this.globe;
    const land = () => {
      this.place(x, y, zoom ?? this.minScale() * DIVE_ZOOM);
      this.clampOffsets();
    };
    if (prefersReducedMotion()) {
      globe.stop();
      land();
    } else {
      land();
      globe.leave(this.flatCamera(), performance.now());
      this.eventBus.emit(new GlobeChangeEvent("map"));
    }
    this.changed = true;
    return true;
  }

  /** Down onto a country, close enough for it to fill much of the view. */
  private diveOnto(player: PlayerView, zoom?: number): boolean {
    const at = player.nameLocation();
    if (!at) return false;
    return this.dive(at.x, at.y, zoom ?? this.countryZoom(player));
  }

  private countryZoom(player: PlayerView): number {
    const { width, height } = this.boundingRect();
    const across = Math.max(30, 1.3 * Math.sqrt(player.numTilesOwned()));
    const zoom = (Math.min(width, height) * COUNTRY_SHARE) / across;
    const least = this.minScale() * 1.5;
    return Math.max(least, Math.min(CLOSEST_DIVE, zoom));
  }

  /** Down onto what is under the pointer; beside the ball, the whole map. */
  private diveUnder(screenX: number, screenY: number): void {
    if (this.globe?.phase === "leaving") return;
    const at = this.screenToWorldCoordinatesFloat(screenX, screenY);
    if (at.x < 0) {
      this.dive(this.game.width() / 2, this.game.height() / 2, this.minScale());
      return;
    }
    this.dive(at.x, at.y);
  }

  /**
   * A click on the globe: down onto the country under it, or onto the place
   * itself where there is none. Beside the ball, nothing happens.
   */
  diveOnClick(screenX: number, screenY: number): void {
    if (this.globe?.phase !== "globe") return;
    const cell = this.screenToWorldCoordinates(screenX, screenY);
    if (!this.game.isValidCoord(cell.x, cell.y)) return;
    const owner = this.game.owner(this.game.ref(cell.x, cell.y));
    if (!owner.isPlayer()) {
      this.dive(cell.x, cell.y);
      return;
    }
    const player = owner as PlayerView;
    const home = player.nameLocation();
    const reach = Math.sqrt(player.numTilesOwned());
    // Land of its own far from its heart: there, not at the heart.
    const near =
      home &&
      Math.hypot(home.x - cell.x, home.y - cell.y) < Math.max(60, reach);
    const { x, y } = near ? home : cell;
    this.dive(x, y, this.countryZoom(player));
  }

  /** Out of the globe, onto the player's own country (or the whole map). */
  leaveGlobe(): void {
    if (!this.onGlobe()) return;
    const me = this.game.myPlayer();
    if (me && this.diveOnto(me)) return;
    this.dive(this.game.width() / 2, this.game.height() / 2, this.minScale());
  }

  private clampOffsets() {
    const canvasRect = this.boundingRect();
    const canvasWidth = canvasRect.width;
    const canvasHeight = canvasRect.height;
    const gameWidth = this.game.width();
    const gameH = this.game.height();
    const scale = this.scale;

    // Allow panning so that up to half of the viewport can be outside the map on each side.
    // This lets a map corner be placed at the screen center, but no further.
    // Derivation (X axis):
    //   gameLeftX = -gameWidth/(2*scale) + offsetX + gameWidth/2 >= -vw/2
    //   gameRightX = (canvasWidth - gameWidth/2)/scale + offsetX + gameWidth/2 <= gameWidth + vw/2
    // Solving gives:
    //   minOffsetX = -gameWidth/2 + (gameWidth - canvasWidth) / (2*scale)
    //   maxOffsetX =  gameWidth/2 + (gameWidth - canvasWidth) / (2*scale)
    const minOffsetX = -gameWidth / 2 + (gameWidth - canvasWidth) / (2 * scale);
    const maxOffsetX = gameWidth / 2 + (gameWidth - canvasWidth) / (2 * scale);

    const minOffsetY = -gameH / 2 + (gameH - canvasHeight) / (2 * scale);
    const maxOffsetY = gameH / 2 + (gameH - canvasHeight) / (2 * scale);

    // Clamp offsets within computed bounds on each axis
    if (this.offsetX < minOffsetX) {
      this.offsetX = minOffsetX;
    } else if (this.offsetX > maxOffsetX) {
      this.offsetX = maxOffsetX;
    }

    if (this.offsetY < minOffsetY) {
      this.offsetY = minOffsetY;
    } else if (this.offsetY > maxOffsetY) {
      this.offsetY = maxOffsetY;
    }
  }

  onMove(event: DragEvent) {
    this.clearTarget();
    if (this.onGlobe()) {
      this.shareRoom();
      this.globe!.drag(event.deltaX, event.deltaY, performance.now());
      return;
    }
    this.offsetX -= event.deltaX / this.scale;
    this.offsetY -= event.deltaY / this.scale;
    this.clampOffsets();
    this.changed = true;
  }

  private clearTarget() {
    if (this.intervalID !== null) {
      clearInterval(this.intervalID);
      this.intervalID = null;
    }
    this.target = null;
    this.targetScale = null;
  }

  override(x: number = 0, y: number = 0, s: number = 1) {
    //hardset view position
    this.clearTarget();
    this.globe?.stop();
    this.offsetX = x;
    this.offsetY = y;
    this.scale = s;
    this.changed = true;
  }

  /** Puts a tile in the middle of the screen, at once. */
  lookAt(x: number, y: number, scale: number) {
    this.globe?.stop();
    this.clearTarget();
    this.place(x, y, scale);
    this.changed = true;
  }

  private place(x: number, y: number, scale: number) {
    const { width, height } = this.boundingRect();
    const mapWidth = this.game.width();
    const mapHeight = this.game.height();
    this.scale = scale;
    this.offsetX = x - mapWidth / 2 - (width - mapWidth) / (2 * scale);
    this.offsetY = y - mapHeight / 2 - (height - mapHeight) / (2 * scale);
  }

  centerAll(fit: number = 1) {
    //position entire map centered on the screen

    const vpWidth = this.boundingRect().width;
    const vpHeight = this.boundingRect().height;
    const mapWidth = this.game.width();
    const mapHeight = this.game.height();

    const scHor = (vpWidth / mapWidth) * fit;
    const scVer = (vpHeight / mapHeight) * fit;
    const tScale = Math.min(scHor, scVer);

    const oHor = (mapWidth - vpWidth) / 2 / tScale;
    const oVer = (mapHeight - vpHeight) / 2 / tScale;

    this.override(oHor, oVer, tScale);
  }
}
