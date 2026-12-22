import {
  CHEAT_BRUSH_MAX,
  CHEAT_CROWDS,
  type CheatCrowd,
  type CheatEdit,
} from "@sovnation/engine-api/Cheats";
import { Structures, UnitType } from "@sovnation/engine-api/game/GameTypes";
import { html, nothing, type TemplateResult } from "lit";
import { customElement } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { GoToUnitEvent } from "../../TransformHandler";
import { translateText } from "../../Utils";
import type { UnitView } from "../../view";
import type { CheatTool } from "../CheatTools";
import { PLACEABLE, unitIcon, unitName } from "../UnitFaces";
import { reloadSeconds } from "../UnitReach";
import { CheatTab } from "./CheatTab";
import { countryMark } from "./CountryPick";
import {
  action,
  choices,
  empty,
  flip,
  group,
  sheet,
  slider,
  stepper,
  tiles,
} from "./parts";
import { MAP_WAYS, type MapWay, type Picks } from "./Picks";

const WAY_ICONS: Record<MapWay, OfIconName> = {
  place: "place",
  paint: "brush",
  edit: "wrench",
  fill: "explosion",
};

const EDIT_ICONS: Record<Picks["edit"], OfIconName> = {
  inspect: "search",
  level_up: "plus",
  level_down: "minus",
  heal: "heart",
  hurt: "warning",
  reload: "cycle",
  switch_off: "emp-missile",
  switch_on: "bolt",
  own: "swap",
  destroy: "trash",
};
const EDITS = Object.keys(EDIT_ICONS) as Picks["edit"][];

const CROWD_ICONS: Record<CheatCrowd, OfIconName> = {
  ships: "warship",
  wars: "sword",
  bombs: "atom-bomb",
  influences: "cat-influence",
};

/** "The map": what a click there does. */
@customElement("cheat-tab-map")
export class MapTab extends CheatTab {
  protected readonly beat = 5;

  render() {
    const { way } = this.picks;
    return html`
      ${choices(
        translateText("cheat_panel.tab.map"),
        MAP_WAYS.map((w) => ({
          value: w,
          text: translateText(`cheat_panel.way.${w}`),
          icon: WAY_ICONS[w],
        })),
        way,
        (w) => this.goWay(w),
        "is-wide",
      )}
      ${
        way === "place"
          ? this.placing()
          : way === "paint"
            ? this.painting()
            : way === "edit"
              ? this.editing()
              : this.filling()
      }
    `;
  }

  /**
   * The other tool comes to hand at once, if one was in it. "Edit" always
   * starts by looking: its card asks for a click on the map, which would be
   * an attack with an empty hand and a loss with the last tool used.
   */
  private goWay(way: MapWay): void {
    if (way === "edit") {
      this.choose({ way, edit: "inspect" }, true);
      return;
    }
    this.pick({ way });
    if (this.tools.current === null) return;
    if (way === "fill") this.tools.drop();
    else this.hold();
  }

  /** Changes a choice, and the tool in hand with it. */
  private choose(some: Partial<Picks>, take = false): void {
    this.pick(some);
    if (take || this.holding()) this.hold();
  }

  /** The tool of the way on screen is in hand. */
  private holding(): boolean {
    return this.tools.current?.kind === this.picks.way;
  }

  private hold(): void {
    const tool = this.tool();
    if (tool === null) this.tools.drop();
    else this.tools.arm(tool);
  }

  private tool(): CheatTool | null {
    const p = this.picks;
    const mine = this.desk.me()?.id() ?? null;
    switch (p.way) {
      case "place": {
        const player = this.known(p.placeFor) ?? mine;
        if (player === null) return null;
        const level = this.levels(p.unit) ? p.level : 1;
        const { unit, count } = p;
        return { kind: "place", player, unit, level, count };
      }
      case "paint": {
        const player = p.erase ? null : (this.known(p.paintFor) ?? mine);
        return {
          kind: "paint",
          player,
          radius: p.radius,
          whole: p.whole,
        };
      }
      case "edit":
        return {
          kind: "edit",
          edit: p.edit,
          player: this.known(p.giveTo) ?? mine,
        };
      case "fill":
        return null;
    }
  }

  /** Some only count by their number. */
  private levels(unit: UnitType): boolean {
    return this.desk.game.config().unitInfo(unit).upgradable === true;
  }

  private known(id: string | null): string | null {
    return this.desk.player(id) === null ? null : id;
  }

  /** The button that takes the tool, and puts it down. */
  private take(text: string): TemplateResult {
    const on = this.holding();
    return action(
      on ? translateText("cheat_panel.put_down") : text,
      () => (on ? this.tools.drop() : this.hold()),
      { icon: on ? "close" : "place", kind: on ? undefined : "main" },
    );
  }

  // ----------------------------------------------------------------- place

  private placing(): TemplateResult {
    const p = this.picks;
    const armed = this.holding();
    return html`
      ${group(
        translateText("cheat_panel.group.for_whom"),
        html`<cheat-country
          .desk=${this.desk}
          .tools=${this.tools}
          .label=${translateText("cheat_panel.group.for_whom")}
          .value=${this.known(p.placeFor) ?? this.desk.me()?.id() ?? null}
          .take=${(id: string | null) => this.choose({ placeFor: id }, true)}
        ></cheat-country>`,
      )}
      ${group(
        translateText("cheat_panel.group.what"),
        html`${PLACEABLE.map((shelf) =>
          shelf.types.length === 0
            ? nothing
            : html`<h4 class="ct-shelf">
                  ${translateText(`build_category.${shelf.key}`)}
                </h4>
                ${tiles(
                  shelf.types.map((type) => ({
                    key: type,
                    icon: unitIcon(type),
                    text: unitName(type),
                    on: armed && p.unit === type,
                    act: () =>
                      armed && p.unit === type
                        ? this.tools.drop()
                        : this.choose({ unit: type }, true),
                  })),
                  "is-five",
                )}`,
        )}`,
      )}
      ${sheet([
        html`<div class="ct-steppers">
          ${
            this.levels(p.unit)
              ? stepper(
                  translateText("cheat_panel.level_word"),
                  p.level,
                  { min: 1, max: 50 },
                  (level) => this.choose({ level }),
                )
              : nothing
          }
          ${stepper(
            translateText("cheat_panel.number_word"),
            p.count,
            { min: 1, max: 50 },
            (count) => this.choose({ count }),
          )}
        </div>`,
      ])}
      ${this.take(
        translateText("cheat_panel.place_unit", { unit: unitName(p.unit) }),
      )}
    `;
  }

  // ----------------------------------------------------------------- paint

  private painting(): TemplateResult {
    const p = this.picks;
    const nobody = translateText("cheat_panel.nobody_land");
    return html`
      ${group(
        translateText("cheat_panel.group.land_to"),
        html`<cheat-country
          .desk=${this.desk}
          .tools=${this.tools}
          .label=${translateText("cheat_panel.group.land_to")}
          .nobody=${nobody}
          .value=${
            p.erase
              ? null
              : (this.known(p.paintFor) ?? this.desk.me()?.id() ?? null)
          }
          .take=${(id: string | null) =>
            this.choose({ paintFor: id, erase: id === null }, true)}
        ></cheat-country>`,
      )}
      ${group(
        translateText("cheat_panel.group.brush"),
        sheet([
          html`<div class="ct-block ${p.whole ? "is-off" : ""}">
            ${slider(
              translateText("cheat_panel.brush_size"),
              p.radius,
              translateText("cheat_panel.tiles", { count: p.radius * 2 + 1 }),
              { min: 1, max: CHEAT_BRUSH_MAX },
              (radius) => this.choose({ radius }),
            )}
          </div>`,
          flip(
            "land",
            translateText("cheat_panel.whole_country"),
            translateText("cheat_panel.whole_country_hint"),
            p.whole,
            () => this.choose({ whole: !p.whole }),
          ),
        ]),
      )}
      ${this.take(translateText("cheat_panel.take_brush"))}
    `;
  }

  // ------------------------------------------------------------------ edit

  private editing(): TemplateResult {
    const p = this.picks;
    const armed = this.holding();
    const unit = this.tools.picked();
    return html`
      ${group(
        translateText("cheat_panel.group.on_click"),
        html`${tiles(
          EDITS.map((edit) => ({
            key: edit,
            icon: EDIT_ICONS[edit],
            text: translateText(`cheat_panel.edit.${edit}`),
            tone: edit === "destroy" ? ("bad" as const) : undefined,
            on: armed && p.edit === edit,
            act: () =>
              armed && p.edit === edit
                ? this.tools.drop()
                : this.choose({ edit }, true),
          })),
        )}
        ${
          p.edit === "own"
            ? html`<cheat-country
                .desk=${this.desk}
                .tools=${this.tools}
                .label=${translateText("cheat_panel.edit.own")}
                .value=${this.known(p.giveTo) ?? this.desk.me()?.id() ?? null}
                .take=${(id: string | null) =>
                  this.choose({ giveTo: id }, true)}
              ></cheat-country>`
            : nothing
        }`,
      )}
      ${group(
        translateText("cheat_panel.group.picked"),
        unit === null
          ? empty(
              translateText(
                armed
                  ? "cheat_panel.nothing_picked"
                  : "cheat_panel.pick_a_tool",
              ),
            )
          : this.unitCard(unit),
      )}
    `;
  }

  private unitCard(unit: UnitView): TemplateResult {
    const owner = unit.owner();
    const type = unit.type();
    const building = Structures.has(type);
    const wait = reloadSeconds(this.desk.game, unit);
    const facts: [string, string][] = [];
    if (unit.level() > 1 || building) {
      facts.push([
        translateText("cheat_panel.level_word"),
        String(unit.level()),
      ]);
    }
    if (unit.hasHealth()) {
      facts.push([
        translateText("cheat_panel.health"),
        `${Math.round(unit.health())} / ${Math.round(unit.maxHealth())}`,
      ]);
    }
    if (wait !== null) {
      facts.push([
        translateText("cheat_panel.reload"),
        wait === 0
          ? translateText("cheat_panel.eyes.ready")
          : translateText("cheat_panel.eyes.wait", { seconds: wait }),
      ]);
    }
    const act = (edit: CheatEdit) => () =>
      this.tools.change(unit, edit, this.known(this.picks.giveTo));
    return sheet([
      html`<div class="ct-unit">
        <i class="ct-badge is-big">
          <of-icon .name=${unitIcon(type)} .size=${20}></of-icon>
        </i>
        <div class="ct-row-words">
          <b>${unitName(type)}</b>
          <span>${countryMark(owner)} ${owner.displayName()}</span>
        </div>
        ${action(
          "",
          () => this.desk.place.eventBus.emit(new GoToUnitEvent(unit)),
          { icon: "focus", title: translateText("cheat_panel.go_see") },
        )}
        ${action("", () => this.tools.letGo(), {
          icon: "close",
          title: translateText("cheat_panel.let_go"),
        })}
      </div>`,
      facts.length === 0
        ? nothing
        : html`<dl class="ct-facts">
            ${facts.map(
              ([name, value]) =>
                html`<div>
                  <dt>${name}</dt>
                  <dd>${value}</dd>
                </div>`,
            )}
          </dl>`,
      html`<div class="ct-actions">
        ${
          building
            ? html`${action(
                translateText("cheat_panel.edit.level_down"),
                act("level_down"),
                { icon: "minus" },
              )}${action(
                translateText("cheat_panel.edit.level_up"),
                act("level_up"),
                { icon: "plus" },
              )}`
            : nothing
        }
        ${action(translateText("cheat_panel.edit.heal"), act("heal"), {
          icon: "heart",
        })}
        ${action(translateText("cheat_panel.edit.hurt"), act("hurt"), {
          icon: "warning",
        })}
        ${
          wait === null
            ? nothing
            : action(translateText("cheat_panel.edit.reload"), act("reload"), {
                icon: "cycle",
              })
        }
        ${
          building
            ? unit.isDisabled()
              ? action(
                  translateText("cheat_panel.edit.switch_on"),
                  act("switch_on"),
                  { icon: "bolt" },
                )
              : action(
                  translateText("cheat_panel.edit.switch_off"),
                  act("switch_off"),
                  { icon: "emp-missile" },
                )
            : nothing
        }
        ${action(translateText("cheat_panel.edit.destroy"), act("destroy"), {
          icon: "trash",
          kind: "danger",
        })}
      </div>`,
    ]);
  }

  // ------------------------------------------------------------------ fill

  private filling(): TemplateResult {
    const { crowd } = this.picks;
    const send = (kind: CheatCrowd) =>
      void this.desk.order(
        { do: "crowd", crowd: kind, amount: crowd },
        translateText(`cheat_panel.crowd.${kind}_done`),
      );
    return html`
      <p class="ct-lead">${translateText("cheat_panel.crowd.lead")}</p>
      ${sheet([
        html`<div class="ct-block">
          ${slider(
            translateText("cheat_panel.crowd.amount"),
            crowd,
            `× ${crowd}`,
            { min: 1, max: 20 },
            (n) => this.pick({ crowd: n }),
          )}
        </div>`,
        ...CHEAT_CROWDS.map(
          (kind) =>
            html`<div class="ct-row">
              <i class="ct-badge">
                <of-icon .name=${CROWD_ICONS[kind]} .size=${14}></of-icon>
              </i>
              <div class="ct-row-words">
                <b>${translateText(`cheat_panel.crowd.${kind}`)}</b>
                <span>${translateText(`cheat_panel.crowd.${kind}_hint`)}</span>
              </div>
              ${action(translateText("cheat_panel.launch"), () => send(kind), {
                kind: "main",
              })}
            </div>`,
        ),
      ])}
    `;
  }
}
