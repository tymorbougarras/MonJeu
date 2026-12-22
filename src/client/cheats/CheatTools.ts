/**
 * The tool the solo test panel holds over the map: set a unit down, paint
 * land, change what is there, tell a country where to strike, play an effect,
 * pick a country. One at a time, instead of the game's own clicks, until it
 * is put down (Escape, a right click, the panel).
 *
 * Under the pointer it shows what a click there would do; the engine has the
 * last word, and its refusals come back through the desk.
 */

import type { CheatAttack, CheatEdit } from "@sovnation/engine-api/Cheats";
import type { TileRef } from "@sovnation/engine-api/game/GameMap";
import {
  type PlayerID,
  PlayerType,
  Structures,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import type { InfluenceKind } from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import {
  bankToCross,
  bridgeDeck,
  type BridgeSite,
  bridgeSiteAt,
} from "@sovnation/engine-lib/game/BridgeRules";
import { EMP_AIM_RADIUS } from "@sovnation/engine-lib/game/EmpRules";
import { GUERRILLA_RADIUS } from "@sovnation/engine-lib/game/InfluenceRules";
import { riversOf } from "@sovnation/engine-lib/game/Rivers";
import { BOMB_SPREAD } from "@sovnation/engine-lib/game/StrikeRules";
import {
  ClosedBy,
  findsGround,
  scaledRadius,
  WORLD_EVENTS,
  type WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { mayBridgeTo } from "../controllers/BridgePreview";
import { BuildBarChangedEvent } from "../hud/BuildCategories";
import { MouseMoveEvent, ToggleStructureEvent } from "../InputHandler";
import type { Zone } from "../render/gl/passes/ZonePass";
import { armedOrder, armOrder, type MapTool } from "../UIState";
import { renderPercent, translateText } from "../Utils";
import type { GameView, PlayerView, UnitView } from "../view";
import type { CheatDesk } from "./CheatDesk";
import { isSky, playShow, type Show } from "./Gallery";
import { EDITABLE, unitName } from "./UnitFaces";
import { unitReach } from "./UnitReach";

export type CheatTool =
  | {
      kind: "place";
      player: PlayerID;
      unit: UnitType;
      level: number;
      count: number;
    }
  | { kind: "paint"; player: PlayerID | null; radius: number; whole: boolean }
  /** "inspect" only picks the unit up, for the panel to show it. */
  | { kind: "edit"; edit: CheatEdit | "inspect"; player: PlayerID | null }
  | {
      kind: "attack";
      player: PlayerID;
      attack: CheatAttack;
      share: number;
      count: number;
    }
  | {
      kind: "influence";
      player: PlayerID;
      influence: InfluenceKind;
      /** The sum, for a bounty. */
      gold: number;
    }
  | { kind: "event"; event: WorldEventKind }
  | { kind: "show"; show: Show }
  | { kind: "pick"; take: (p: PlayerView) => void }
  | { kind: "revive" };

/** What a click would do now. */
interface Reading {
  title: string;
  detail: string;
  bad: boolean;
  zones: Zone[];
}

const WHITE = [1, 1, 1] as const;
const GOOD = [0.16, 0.78, 0.45] as const;
const BAD = [0.93, 0.26, 0.25] as const;

/** A click this far (screen pixels) from a unit is meant for it. */
const PICK_PX = 24;
/** What the engine still counts as "here" (CheatOrderExecution). */
const CLICK_REACH = 12;
/** The reading is worked out again at most this often (ms). */
const READ_EVERY = 60;
/** A stroke of the brush sends a dab at most this often (ms). */
const DAB_EVERY = 90;
const EDGE = 12;

export class CheatTools {
  private tool: CheatTool | null = null;
  private pointer: { x: number; y: number } | null = null;
  private tag: HTMLDivElement | null = null;
  private tagKey = "";
  private lastRead = 0;
  /** The brush is down: where its last dab went. */
  private stroke: { pointer: number; at: TileRef | null; when: number } | null =
    null;
  /** The unit last clicked with the edit tool. */
  private pickedUp: number | null = null;
  private offTick: (() => void) | null = null;

  private readonly mapTool: MapTool = {
    click: (x, y) => this.click(x, y),
    drop: () => this.drop(),
  };

  constructor(private readonly desk: CheatDesk) {
    const { eventBus } = desk.place;
    eventBus.on(MouseMoveEvent, this.onMove);
    eventBus.on(BuildBarChangedEvent, this.onOtherTool);
    this.offTick = desk.onTick(() => this.read());
    // Before InputHandler, which would move the map instead.
    window.addEventListener("pointerdown", this.onBrushDown, true);
    window.addEventListener("pointermove", this.onBrushMove, true);
    window.addEventListener("pointerup", this.onBrushUp, true);
    window.addEventListener("pointercancel", this.onBrushUp, true);
  }

  dispose(): void {
    this.drop();
    const { eventBus } = this.desk.place;
    eventBus.off(MouseMoveEvent, this.onMove);
    eventBus.off(BuildBarChangedEvent, this.onOtherTool);
    this.offTick?.();
    window.removeEventListener("pointerdown", this.onBrushDown, true);
    window.removeEventListener("pointermove", this.onBrushMove, true);
    window.removeEventListener("pointerup", this.onBrushUp, true);
    window.removeEventListener("pointercancel", this.onBrushUp, true);
    this.tag?.remove();
    this.tag = null;
  }

  get current(): CheatTool | null {
    return this.tool;
  }

  /** The unit the edit tool holds, while it is still there. */
  picked(): UnitView | null {
    if (this.pickedUp === null) return null;
    const unit = this.desk.game.unit(this.pickedUp);
    if (unit === undefined || !unit.isActive()) {
      this.pickedUp = null;
      return null;
    }
    return unit;
  }

  letGo(): void {
    this.pickedUp = null;
    this.read();
    this.desk.changed();
  }

  /** Takes `tool` in hand; the game's own is put down. */
  arm(tool: CheatTool): void {
    const { ui, eventBus } = this.desk.place;
    if (armedOrder(ui) !== null || ui.operationsOpen === true) {
      armOrder(ui, null);
      ui.operationsOpen = false;
      eventBus.emit(new BuildBarChangedEvent());
    }
    if (ui.ghostStructure !== null) {
      ui.ghostStructure = null;
      eventBus.emit(new ToggleStructureEvent(null));
    }
    this.tool = tool;
    ui.mapTool = this.mapTool;
    document.body.classList.add("sov-cheat-aim");
    this.read();
    this.desk.changed();
  }

  drop(): void {
    if (this.tool === null) return;
    this.tool = null;
    this.stroke = null;
    this.desk.place.ui.mapTool = null;
    document.body.classList.remove("sov-cheat-aim");
    this.desk.place.view.setZones("tool", []);
    this.tag?.classList.remove("is-on");
    this.tagKey = "";
    this.desk.changed();
  }

  // ------------------------------------------------------------- listeners

  private onMove = (e: MouseMoveEvent): void => {
    this.pointer = { x: e.x, y: e.y };
    if (this.tool === null) return;
    this.placeTag();
    if (performance.now() - this.lastRead >= READ_EVERY) this.read();
  };

  /** One thing in hand at a time: whatever the game arms wins. */
  private onOtherTool = (): void => {
    if (this.tool === null) return;
    const { ui } = this.desk.place;
    if (armedOrder(ui) !== null || ui.ghostStructure !== null) this.drop();
  };

  private onBrushDown = (e: PointerEvent): void => {
    if (this.tool?.kind !== "paint" || this.tool.whole) return;
    if (e.button !== 0 || !isMap(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    // The panel's fields let go of the keyboard, as with any click outside.
    (document.activeElement as HTMLElement | null)?.blur();
    this.stroke = { pointer: e.pointerId, at: null, when: 0 };
    this.dab(e.clientX, e.clientY);
  };

  private onBrushMove = (e: PointerEvent): void => {
    if (this.stroke?.pointer !== e.pointerId) return;
    if (performance.now() - this.stroke.when >= DAB_EVERY) {
      this.dab(e.clientX, e.clientY);
    }
  };

  private onBrushUp = (e: PointerEvent): void => {
    if (this.stroke?.pointer !== e.pointerId) return;
    e.stopImmediatePropagation();
    if (e.type === "pointerup") this.dab(e.clientX, e.clientY);
    this.stroke = null;
  };

  /** Paints here, and between here and the last dab. */
  private dab(x: number, y: number): void {
    const { tool, stroke } = this;
    if (tool?.kind !== "paint" || stroke === null) return;
    const to = this.tileAt(x, y);
    if (to === null) return;
    const from = stroke.at;
    stroke.at = to;
    stroke.when = performance.now();
    if (from === to) return;
    const { game } = this.desk;
    const start = from ?? to;
    const [x0, y0] = [game.x(start), game.y(start)];
    const [dx, dy] = [game.x(to) - x0, game.y(to) - y0];
    const steps = Math.min(
      12,
      Math.max(1, Math.ceil(Math.hypot(dx, dy) / Math.max(1, tool.radius))),
    );
    for (let i = 1; i <= steps; i++) {
      const px = Math.round(x0 + (dx * i) / steps);
      const py = Math.round(y0 + (dy * i) / steps);
      if (!game.isValidCoord(px, py)) continue;
      this.paint(tool, game.ref(px, py));
    }
  }

  private paint(tool: CheatTool & { kind: "paint" }, tile: TileRef): void {
    void this.desk.order(
      {
        do: "paint",
        player: tool.player,
        tile,
        radius: tool.radius,
        ...(tool.whole ? { whole: true } : {}),
      },
      null,
    );
  }

  // ----------------------------------------------------------------- click

  private click(x: number, y: number): void {
    const { tool, desk } = this;
    if (tool === null) return;
    const { camera } = desk.place;
    if (camera.onGlobe() && needsTheGround(tool)) {
      camera.diveOnClick(x, y);
      return;
    }
    const tile = this.tileAt(x, y);
    if (tile === null) return;
    this.pointer = { x, y };
    switch (tool.kind) {
      case "place":
        void desk.order(
          {
            do: "place",
            player: tool.player,
            unit: tool.unit,
            tile,
            level: tool.level,
            count: tool.count,
          },
          translateText("cheat_panel.said.placed", {
            unit: unitName(tool.unit),
            name: this.nameOf(tool.player),
          }),
        );
        return;
      case "paint":
        // A press paints as it goes (onBrushDown); this is a whole country.
        this.paint(tool, tile);
        return;
      case "edit":
        this.edit(tool, tile);
        return;
      case "attack":
        void desk.order(
          {
            do: "attack",
            player: tool.player,
            attack: tool.attack,
            tile,
            share: tool.share,
            count: tool.count,
          },
          tool.attack === "attack"
            ? // It masses at the border first, as in any game.
              translateText("cheat_panel.said.massing", {
                name: this.nameOf(tool.player),
              })
            : translateText("cheat_panel.said.ordered", {
                order: translateText(`cheat_panel.attack.${tool.attack}`),
                name: this.nameOf(tool.player),
              }),
        );
        return;
      case "influence":
        this.cast(tool, tile);
        return;
      case "event":
        void desk.order(
          { do: "event", kind: tool.event, tile },
          translateText("cheat_panel.said.event", {
            name: eventName(tool.event),
          }),
        );
        return;
      case "show":
        playShow(tool.show, desk, x, y);
        return;
      case "pick": {
        const p = this.countryAt(tile);
        if (p === null) return;
        const { take } = tool;
        this.drop();
        take(p);
        return;
      }
      case "revive":
        this.drop();
        void desk.revive(tile);
        return;
    }
  }

  /** Null: one that is aimed at nowhere, a mobilization. */
  cast(
    {
      player,
      influence,
      gold,
    }: Omit<CheatTool & { kind: "influence" }, "kind">,
    tile: TileRef | null,
  ): void {
    void this.desk.order(
      {
        do: "influence",
        player,
        kind: influence,
        ...(tile === null ? {} : { tile }),
        ...(influence === "bounty" ? { gold } : {}),
      },
      translateText("cheat_panel.said.ordered", {
        order: translateText(`influence.name.${influence}`),
        name: this.nameOf(player),
      }),
    );
  }

  private edit(tool: CheatTool & { kind: "edit" }, tile: TileRef): void {
    const unit = this.unitAt(tile);
    if (unit === null) {
      this.desk.say(translateText("cheat_panel.refusal.no_unit"), "bad");
      return;
    }
    if (tool.edit === "inspect") {
      this.pickedUp = unit.id();
      this.desk.changed();
      return;
    }
    this.change(unit, tool.edit, tool.player);
  }

  change(unit: UnitView, edit: CheatEdit, to: PlayerID | null): void {
    void this.desk.order(
      {
        do: "edit",
        unit: unit.id(),
        edit,
        ...(edit === "own" && to !== null ? { player: to } : {}),
      },
      translateText("cheat_panel.said.edited", {
        edit: translateText(`cheat_panel.edit.${edit}`),
        unit: unitName(unit.type()),
      }),
    );
  }

  // --------------------------------------------------------------- reading

  private nameOf(id: PlayerID | null): string {
    const p = this.desk.player(id);
    return p === null ? translateText("cheat_panel.nobody") : p.displayName();
  }

  tileAt(x: number, y: number): TileRef | null {
    const { game, place } = this.desk;
    const cell = place.camera.screenToWorldCoordinates(x, y);
    return game.isValidCoord(cell.x, cell.y) ? game.ref(cell.x, cell.y) : null;
  }

  private countryAt(tile: TileRef): PlayerView | null {
    const owner = this.desk.game.owner(tile);
    return owner.isPlayer() ? (owner as PlayerView) : null;
  }

  /** What stands nearest the pointer, among what the player sees. */
  private unitAt(tile: TileRef): UnitView | null {
    const { game, place } = this.desk;
    const reach = Math.max(2, PICK_PX / place.camera.scale);
    const near = game
      // Those being built or switched off too: they are there to be changed.
      .nearbyUnits(tile, reach, EDITABLE, undefined, true)
      .filter(
        ({ unit }) => Structures.has(unit.type()) || this.desk.sees(unit),
      );
    near.sort((a, b) => a.distSquared - b.distSquared);
    return near[0]?.unit ?? null;
  }

  private read(): void {
    this.onOtherTool();
    if (this.tool === null) return;
    this.lastRead = performance.now();
    const p = this.pointer;
    const tile = p === null ? null : this.tileAt(p.x, p.y);
    const reading = tile === null ? null : this.reading(this.tool, tile);
    this.desk.place.view.setZones("tool", reading?.zones ?? []);
    this.showTag(reading);
  }

  private reading(tool: CheatTool, tile: TileRef): Reading {
    const down =
      this.desk.place.camera.onGlobe() && needsTheGround(tool)
        ? translateText("cheat_panel.tool.dive")
        : null;
    switch (tool.kind) {
      case "place": {
        if (tool.unit === UnitType.MilitaryBridge) {
          return this.bridgeReading(tool, tile);
        }
        const reach = unitReach(this.desk.game, tool.unit, tool.level);
        const bad = this.placeRefusal(tool.unit, tile);
        return {
          title: `${unitName(tool.unit)} · ${this.nameOf(tool.player)}`,
          detail: bad ?? this.amountText(tool),
          bad: bad !== null,
          zones: [
            ...(reach > 0 ? [this.zone(tile, reach, WHITE, 0.05, 0.7)] : []),
            this.zone(tile, 4, bad === null ? GOOD : BAD, 0.25, 0.95),
          ],
        };
      }
      case "paint": {
        const color = this.colorOf(tool.player);
        const country = this.countryAt(tile);
        const nobody = tool.whole && country === null;
        return {
          title:
            tool.player === null
              ? translateText("cheat_panel.tool.unpaint")
              : translateText("cheat_panel.tool.paint", {
                  name: this.nameOf(tool.player),
                }),
          detail: nobody
            ? translateText("cheat_panel.tool.paint_nobody")
            : tool.whole
              ? translateText("cheat_panel.tool.paint_whole", {
                  name: country!.displayName(),
                })
              : "",
          bad: nobody,
          zones: tool.whole
            ? []
            : [this.zone(tile, tool.radius + 0.5, color, 0.22, 1)],
        };
      }
      case "edit": {
        if (down !== null) {
          return {
            title: translateText(`cheat_panel.edit.${tool.edit}`),
            detail: down,
            bad: false,
            zones: [],
          };
        }
        const unit = this.unitAt(tile);
        const held = this.picked();
        const zones = [];
        if (held !== null) {
          zones.push(this.zone(held.tile(), 6, WHITE, 0.18, 1));
        }
        if (unit === null) {
          return {
            title: translateText("cheat_panel.tool.edit_none"),
            detail: "",
            bad: false,
            zones,
          };
        }
        zones.push(this.zone(unit.tile(), 6, GOOD, 0.2, 1));
        const name = `${unitName(unit.type())} · ${unit.owner().displayName()}`;
        return {
          title:
            tool.edit === "inspect"
              ? name
              : translateText(`cheat_panel.edit.${tool.edit}`),
          detail: tool.edit === "inspect" ? this.stateText(unit) : name,
          bad: false,
          zones,
        };
      }
      case "attack": {
        const target = this.countryAt(tile);
        const own = target !== null && target.id() === tool.player;
        return {
          title: `${this.nameOf(tool.player)} · ${translateText(`cheat_panel.attack.${tool.attack}`)}`,
          detail: own
            ? translateText("cheat_panel.refusal.own_land")
            : translateText("cheat_panel.tool.on", {
                name:
                  target === null
                    ? translateText("cheat_panel.free_land")
                    : target.displayName(),
              }) + this.forceText(tool),
          bad: own,
          zones: [
            this.zone(
              tile,
              this.blast(tool.attack),
              own ? BAD : GOOD,
              0.16,
              0.95,
            ),
          ],
        };
      }
      case "influence":
        return this.influenceReading(tool, tile);
      case "event": {
        const info = WORLD_EVENTS[tool.event];
        const { game } = this.desk;
        const on = game.worldEvents.all().some((e) => e.kind === tool.event);
        const bad = on || !findsGround(game, tool.event, tile);
        const radius = scaledRadius(game, info.radius);
        return {
          title: eventName(tool.event),
          detail: bad
            ? translateText(
                on
                  ? "cheat_panel.refusal.running"
                  : game.isLand(tile)
                    ? "cheat_panel.refusal.needs_water"
                    : "cheat_panel.refusal.needs_land",
              )
            : this.waterNote(tool.event, tile, radius),
          bad,
          zones:
            info.radius === 0
              ? []
              : [this.zone(tile, radius, bad ? BAD : GOOD, 0.14, 0.9)],
        };
      }
      case "show":
        return {
          title: translateText(`cheat_panel.show.${tool.show}`),
          detail: down ?? translateText("cheat_panel.tool.show"),
          bad: false,
          zones: [],
        };
      case "pick": {
        const p = this.countryAt(tile);
        return {
          title:
            p === null
              ? translateText("cheat_panel.tool.pick")
              : p.displayName(),
          detail: "",
          bad: false,
          zones: [],
        };
      }
      case "revive": {
        const bad = !this.desk.game.isLand(tile);
        return {
          title: translateText("cheat_panel.tool.revive"),
          detail: bad ? translateText("cheat_panel.refusal.needs_land") : "",
          bad,
          zones: [this.zone(tile, 14, bad ? BAD : GOOD, 0.2, 0.95)],
        };
      }
    }
  }

  /** What an event would find of the water it needs there, "" when it does. */
  private waterNote(
    event: WorldEventKind,
    tile: TileRef,
    radius: number,
  ): string {
    const { game } = this.desk;
    const { water, closes } = WORLD_EVENTS[event];
    if (water !== undefined && !game.config().seasons()) {
      return translateText("cheat_panel.tool.no_seasons");
    }
    const flood = closes === ClosedBy.Flood;
    if (water !== "dry" && !flood) return "";
    const rivers = riversOf(game);
    const [cx, cy] = [game.x(tile) >> 1, game.y(tile) >> 1];
    const r = radius >> 1;
    for (let y = Math.max(0, cy - r); y <= cy + r && y < rivers.height; y++) {
      const wide = Math.floor(Math.sqrt(r * r - (y - cy) * (y - cy)));
      for (let x = cx - wide; x <= cx + wide; x++) {
        const cell = y * rivers.width + mod(x, rivers.width);
        if (flood ? rivers.rank(cell) > 0 : rivers.isRiver(cell)) return "";
      }
    }
    return translateText(
      `cheat_panel.tool.no_river_${flood ? "flood" : "dry"}`,
    );
  }

  /** Whom a click there is about, as the engine finds it (CheatInfluence). */
  private influenceReading(
    tool: CheatTool & { kind: "influence" },
    tile: TileRef,
  ): Reading {
    let target = this.countryAt(tile);
    if (target === null) {
      this.near(tile, CLICK_REACH, (t) => {
        const p = this.countryAt(t);
        if (p === null || p.id() === tool.player) return false;
        target = p;
        return true;
      });
    }
    const bad =
      target === null
        ? "no_target"
        : target.id() === tool.player
          ? "own_land"
          : target.type() === PlayerType.Bot && tool.influence !== "guerrilla"
            ? "tribe"
            : null;
    const sum =
      tool.influence === "bounty" ? ` · ${renderNumber(tool.gold)}` : "";
    return {
      title: `${this.nameOf(tool.player)} · ${translateText(`influence.name.${tool.influence}`)}`,
      detail:
        bad === null
          ? translateText("cheat_panel.tool.on", {
              name: target!.displayName(),
            }) + sum
          : translateText(`cheat_panel.refusal.${bad}`),
      bad: bad !== null,
      zones: [
        this.zone(
          tile,
          tool.influence === "guerrilla" ? GUERRILLA_RADIUS : 8,
          bad === null ? GOOD : BAD,
          0.16,
          0.95,
        ),
      ],
    };
  }

  /** The bridge a click would set down, from bank to bank (CheatLand). */
  private bridgeReading(
    tool: CheatTool & { kind: "place" },
    tile: TileRef,
  ): Reading {
    const { game } = this.desk;
    const p = this.desk.player(tool.player);
    const site = p === null ? null : bridgeFor(game, p, tile);
    const deck = site === null ? [] : bridgeDeck(game, site.near, site.far);
    return {
      title: `${unitName(tool.unit)} · ${this.nameOf(tool.player)}`,
      detail:
        site === null ? translateText("cheat_panel.refusal.no_crossing") : "",
      bad: site === null,
      zones: [
        site === null
          ? this.zone(tile, 4, BAD, 0.25, 0.95)
          : {
              circles: deck.map((t) => ({ x: game.x(t), y: game.y(t), r: 2 })),
              color: GOOD,
              fill: 0.25,
              line: 0.95,
            },
      ],
    };
  }

  /** What the engine would refuse for the place alone, or null. */
  private placeRefusal(unit: UnitType, tile: TileRef): string | null {
    const { game } = this.desk;
    const sails =
      unit === UnitType.Warship ||
      unit === UnitType.Submarine ||
      unit === UnitType.AircraftCarrier;
    const shore =
      unit === UnitType.Port ||
      unit === UnitType.CoastalBattery ||
      unit === UnitType.Fishery;
    const fits = (t: TileRef) =>
      sails
        ? game.isWater(t)
        : game.isLand(t) &&
          !game.isImpassable(t) &&
          (!shore || game.isShore(t));
    if (this.near(tile, CLICK_REACH, fits)) return null;
    return translateText(
      `cheat_panel.refusal.${sails ? "needs_water" : shore ? "needs_shore" : "needs_land"}`,
    );
  }

  private near(
    tile: TileRef,
    reach: number,
    fits: (t: TileRef) => boolean,
  ): boolean {
    const { game } = this.desk;
    if (fits(tile)) return true;
    const [x0, y0] = [game.x(tile), game.y(tile)];
    for (let y = y0 - reach; y <= y0 + reach; y++) {
      for (let x = x0 - reach; x <= x0 + reach; x++) {
        if (game.isValidCoord(x, y) && fits(game.ref(x, y))) return true;
      }
    }
    return false;
  }

  private amountText(tool: CheatTool & { kind: "place" }): string {
    const parts: string[] = [];
    if (tool.count > 1) parts.push(`× ${tool.count}`);
    if (tool.level > 1) {
      parts.push(translateText("cheat_panel.level", { level: tool.level }));
    }
    return parts.join(" · ");
  }

  private stateText(unit: UnitView): string {
    const parts: string[] = [];
    if (unit.level() > 1) {
      parts.push(translateText("cheat_panel.level", { level: unit.level() }));
    }
    if (unit.hasHealth()) {
      parts.push(renderPercent((unit.health() / unit.maxHealth()) * 100));
    }
    return parts.join(" · ");
  }

  private forceText(tool: CheatTool & { kind: "attack" }): string {
    if (TROOP_ATTACKS.has(tool.attack)) {
      const p = this.desk.player(tool.player);
      if (p === null) return "";
      return ` · ${translateText("cheat_panel.soldiers", {
        troops: renderTroops(p.troops() * tool.share),
      })}`;
    }
    return tool.count === 1 ? "" : ` · × ${tool.count}`;
  }

  /** About what the order touches. */
  private blast(attack: CheatAttack): number {
    const config = this.desk.game.config();
    switch (attack) {
      case "atom":
        return config.nukeMagnitudes(UnitType.AtomBomb).outer;
      case "hydrogen":
        return config.nukeMagnitudes(UnitType.HydrogenBomb).outer;
      case "mirv":
        return 95;
      case "emp":
        return EMP_AIM_RADIUS;
      case "salvo":
      case "bombers":
        return BOMB_SPREAD;
      default:
        return 8;
    }
  }

  private colorOf(id: PlayerID | null): readonly [number, number, number] {
    const p = this.desk.player(id);
    if (p === null) return WHITE;
    const { r, g, b } = p.territoryColor().toRgb();
    return [r / 255, g / 255, b / 255];
  }

  private zone(
    tile: TileRef,
    r: number,
    color: readonly [number, number, number],
    fill: number,
    line: number,
  ): Zone {
    const { game } = this.desk;
    return {
      circles: [{ x: game.x(tile), y: game.y(tile), r }],
      color,
      fill,
      line,
    };
  }

  // -------------------------------------------------------------- the tag

  private showTag(reading: Reading | null): void {
    if (reading === null || this.pointer === null) {
      this.tag?.classList.remove("is-on");
      this.tagKey = "";
      return;
    }
    if (this.tag === null) {
      this.tag = document.createElement("div");
      this.tag.className = "sov-aim-tag sov-cheat-tag";
      document.body.appendChild(this.tag);
    }
    const key = `${reading.bad}|${reading.title}|${reading.detail}`;
    if (key !== this.tagKey) {
      this.tagKey = key;
      const title = document.createElement("b");
      title.textContent = reading.title;
      const lines: HTMLElement[] = [title];
      if (reading.detail !== "") {
        const detail = document.createElement("span");
        detail.textContent = reading.detail;
        lines.push(detail);
      }
      this.tag.replaceChildren(...lines);
      this.tag.dataset.kind = reading.bad ? "bad" : "good";
    }
    this.tag.classList.add("is-on");
    this.placeTag();
  }

  private placeTag(): void {
    const p = this.pointer;
    if (this.tag === null || p === null) return;
    const over = document.elementFromPoint(p.x, p.y);
    this.tag.classList.toggle("is-away", over !== null && !isMap(over));
    const w = this.tag.offsetWidth;
    const h = this.tag.offsetHeight;
    // The panel, when it holds the edge, lies over the tag (CheatConsole).
    const { classList, style } = document.body;
    const panel = classList.contains("sov-cheats-docked")
      ? parseFloat(style.getPropertyValue("--sov-cheats-w")) || 0
      : 0;
    const right = window.innerWidth - EDGE - panel;
    const x = p.x + 22 + w > right ? p.x - 18 - w : p.x + 22;
    const y = Math.max(EDGE, p.y - h - 6);
    this.tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
}

const TROOP_ATTACKS: ReadonlySet<CheatAttack> = new Set([
  "attack",
  "landing",
  "assault",
]);

/** From a bank of the country's own first, as the engine does. */
function bridgeFor(
  game: GameView,
  p: PlayerView,
  tile: TileRef,
): BridgeSite | null {
  const open = mayBridgeTo(game, p);
  const own = bridgeSiteAt(
    game,
    p.smallID(),
    tile,
    (far) => (open(far) ? null : "peace"),
    () => true,
  );
  if (typeof own !== "string") return own;
  return own === "no_bank" || own === "too_wide"
    ? bankToCross(game, tile, open)
    : null;
}

/** One building can't be picked out from space, and no weather is drawn there:
 *  down on the map first. All the rest works from up there too. */
function needsTheGround(tool: CheatTool): boolean {
  return tool.kind === "edit" || (tool.kind === "show" && isSky(tool.show));
}

function mod(x: number, n: number): number {
  return ((x % n) + n) % n;
}

/** The map itself, not something laid over it (InputHandler's canvas). */
function isMap(target: EventTarget | null): boolean {
  return target instanceof Element && target.id === "game-input-overlay";
}

export function eventName(kind: WorldEventKind): string {
  return translateText(`cheat_panel.event.${WORLD_EVENTS[kind].key}`);
}
