import {
  eventCentre,
  WORLD_EVENT_KINDS,
  WORLD_EVENTS,
  type WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { holdAmbience, type Place } from "../../controllers/AmbienceController";
import type { DangerKind } from "../../hud/danger/DangerArt";
import type { SceneName } from "../../render/gl/effects/scenes";
import { holdSun } from "../../render/gl/utils/SunPosition";
import { currentDa, DAS, type Da, saveDa } from "../../sovnation/Da";
import { GoToPositionEvent } from "../../TransformHandler";
import { renderClock, translateText } from "../../Utils";
import { eventName } from "../CheatTools";
import {
  ALERTS,
  AMBIENCES,
  ambienceKey,
  ENDINGS,
  GALLERY,
  playAlert,
  playEnding,
  type SkyShow,
} from "../Gallery";
import { playStory, STORIES, type StoryShow } from "../StoryShows";
import { CheatTab } from "./CheatTab";
import { action, choices, group, row, sheet, slider, tiles } from "./parts";

const SHOW_ICONS: Record<SceneName | SkyShow, OfIconName> = {
  sky_rain: "flood",
  sky_storm: "storm",
  sky_snow: "snowflake",
  sky_aurora: "sparkle",
  omen_atom: "target",
  omen_hydrogen: "target",
  omen_mirv: "target",
  omen_strike: "target",
  omen_emp: "target",
  atom: "atom-bomb",
  hydrogen: "hydrogen-bomb",
  mirv_opens: "mirv",
  mirv_lance: "mirv",
  mirv_end: "explosion",
  emp_launch: "emp-missile",
  emp_hit: "emp-missile",
  power_back: "bolt",
  strike: "salvo",
  bomb_stick: "bomber",
  silo_launch: "missile-silo",
  silo_launch_big: "missile-silo",
  sam_launch: "sam-launcher",
  shot_down: "explosion",
  emp_stopped: "explosion",
  front_advance: "army",
  front_skirmish: "sword",
  front_battle: "sword",
  front_breakthrough: "army",
  front_furnace: "fire",
  front_siege: "defense-post",
  ship_launched: "warship",
  cannon: "warship",
  shell_hit: "explosion",
  sea_launch: "submarine",
  surfaces: "submarine",
  dives: "submarine",
  boarded: "trade-ship",
  beach: "landing",
  warship_lost: "warship",
  submarine_lost: "submarine",
  carrier_lost: "carrier",
  trade_lost: "trade-ship",
  take_off: "airport",
  catapult: "carrier",
  dogfight: "airport",
  paradrop: "assault",
  jet_lost: "airport",
  bomber_lost: "bomber",
  transport_lost: "airlift",
  building_done: "build",
  building_better: "upgrade",
  building_falls: "city",
  coins: "gold",
  country_falls: "land",
  firework: "sparkle",
  ice_shatters: "snowflake",
  bridge_snaps: "military-bridge",
  grid_falls: "bolt",
  transformer_blows: "bolt",
  town_relights: "city",
  purse_opens: "inf-bounty",
  land_pays: "gold",
};

const ALERT_ICONS: Record<DangerKind, OfIconName> = {
  attack: "sword",
  landing: "landing",
  strike: "salvo",
  airborne: "assault",
  nuke: "atom-bomb",
  mirv: "mirv",
  fleet: "carrier",
  betrayal: "traitor",
};

const AMBIENCE_ICONS: Record<Place, OfIconName> = {
  "amb/space": "globe",
  "amb/sky": "wind",
  "amb/sea": "waves",
  "amb/land": "land",
  "amb/south": "sun",
  "amb/savanna": "drought",
  "amb/jungle": "leaf",
  "amb/desert": "heat",
  "amb/cold": "snowflake",
  "amb/rain": "rain",
  "amb/storm": "storm",
  "amb/flood": "flood",
  "amb/night": "moon",
  "amb/city": "city",
  "amb/farm": "farm",
  "amb/forest": "lumber-camp",
  "amb/factory": "factory",
  "amb/port": "port",
  "amb/airport": "airport",
  "amb/mine": "gold-mine",
  "amb/pump": "oil-well",
  "amb/silo": "missile-silo",
  "amb/radar": "sam-launcher",
  "amb/night-south": "moon",
  "amb/night-savanna": "moon",
  "amb/night-jungle": "moon",
  "amb/night-desert": "moon",
  "amb/night-cold": "moon",
  "amb/night-sea": "moon",
  "amb/night-city": "moon",
  "amb/train": "train",
  "amb/fishery": "fishery",
  "amb/ship": "warship",
  "amb/deep": "submarine",
  "amb/plane": "plane",
  "amb/jet": "fighter",
  "amb/grain": "grain-fields",
  "amb/plantation": "plantation",
  "amb/gas": "gas-field",
  "amb/quarry": "rare-earth-mine",
  "amb/uranium": "uranium-mine",
  "amb/woods": "tree",
  "amb/falls": "river",
  "amb/river": "river",
  "amb/volcano": "fire-wild",
  "amb/spring": "heat",
  "amb/reef": "fishery",
  "amb/village": "house",
  "amb/works": "build",
  "amb/post": "defense-post",
  "amb/battery": "coastal-battery",
  "amb/bridge": "military-bridge",
  "amb/snow": "snow",
  "amb/aurora": "sparkle",
  "amb/locusts": "beetle",
};

/** By the key of WORLD_EVENTS. */
const EVENT_ICONS: Record<string, OfIconName> = {
  pirates: "skull",
  sea_storm: "storm",
  hurricane: "hurricane",
  heatwave: "heat",
  drought: "drought",
  flood: "flood",
  great_cold: "cold",
  earthquake: "quake",
  volcano: "terrain",
  forest_fire: "fire",
  resource_boom: "trend-up",
  market_crash: "trend-down",
  epidemic: "virus",
  port_strike: "megaphone",
  tsunami: "waves",
  sandstorm: "wind",
  sea_ice: "snowflake",
  coup: "barricade",
  new_deposit: "diamond",
  locusts: "beetle",
};

const STORY_ICONS: Record<StoryShow, OfIconName> = {
  battle: "sword",
  battle_others: "sword",
  stone: "stone",
  ship: "medal",
  ship_lost: "warship",
  ship_sunk: "warship",
  wonder_won: "star",
  wonder_pays: "gold",
  wonder_lost: "star",
  film: "film",
  page: "newspaper",
};

const SHELF_ICONS: Record<string, OfIconName> = {
  bombs: "atom-bomb",
  front: "sword",
  sea: "warship",
  air: "airport",
  country: "city",
  influence: "cat-influence",
  sky: "wind",
  alerts: "report",
  ambiences: "terrain",
  endings: "crown",
  story: "book",
};
/** Shelves that play at once, without a click on the map. */
const AT_ONCE = ["alerts", "ambiences", "story", "endings"];

/** "The show": every effect, sound and event of the game, on demand. */
@customElement("cheat-tab-show")
export class ShowTab extends CheatTab {
  /** Kept over a change of tab: the sun stays held meanwhile. */
  private static hour: number | null = null;
  /** The way to the globe turns with the camera, moved by hand too. */
  protected readonly beat = 3;
  @state() private da: Da = currentDa();
  @state() private anywhere = false;
  @state() private ambience: Place | null = null;

  render() {
    return html`${this.gallery()} ${this.events()} ${this.globe()}
    ${this.light()} ${this.bare()}`;
  }

  disconnectedCallback(): void {
    this.listen(null);
    super.disconnectedCallback();
  }

  /** The panel closes for good: the sun is the game's again. */
  static letGoOfTheSun(): void {
    ShowTab.hour = null;
    holdSun(null);
  }

  // --------------------------------------------------------------- gallery

  private gallery(): TemplateResult {
    const { shelf } = this.picks;
    const { current } = this.tools;
    return group(
      translateText("cheat_panel.group.gallery"),
      html`${choices(
          translateText("cheat_panel.group.gallery"),
          [...GALLERY.map((g) => g.key), ...AT_ONCE].map((key) => ({
            value: key,
            text: "",
            icon: SHELF_ICONS[key],
            title: translateText(`cheat_panel.shelf.${key}`),
          })),
          shelf,
          (s) => {
            if (current?.kind === "show") this.tools.drop();
            this.listen(null);
            this.pick({ shelf: s });
          },
          "is-icons",
        )}
        <h4 class="ct-shelf">${translateText(`cheat_panel.shelf.${shelf}`)}</h4>
        ${this.shelf(shelf)}
        <p class="ct-lead">
          ${translateText(
            AT_ONCE.includes(shelf)
              ? `cheat_panel.show_${shelf}_lead`
              : "cheat_panel.show_lead",
          )}
        </p>`,
    );
  }

  private shelf(shelf: string): TemplateResult {
    if (shelf === "alerts") {
      return tiles(
        ALERTS.map((kind) => ({
          key: kind,
          icon: ALERT_ICONS[kind],
          text: translateText(`cheat_panel.show.alert_${kind}`),
          act: () => playAlert(kind, this.desk),
        })),
      );
    }
    if (shelf === "story") {
      return tiles(
        STORIES.map((show) => ({
          key: show,
          icon: STORY_ICONS[show],
          text: translateText(`cheat_panel.show.story_${show}`),
          act: () => playStory(show, this.desk),
        })),
      );
    }
    if (shelf === "endings") {
      return tiles(
        ENDINGS.map((kind) => ({
          key: kind,
          icon: kind === "victory" ? ("crown" as const) : ("skull" as const),
          text: translateText(`cheat_panel.show.ending_${kind}`),
          act: () => void playEnding(kind, this.desk),
        })),
      );
    }
    if (shelf === "ambiences") {
      return tiles(
        AMBIENCES.map((place) => {
          const on = this.ambience === place;
          return {
            key: place,
            icon: AMBIENCE_ICONS[place],
            text: translateText(`cheat_panel.show.${ambienceKey(place)}`),
            on,
            act: () => this.listen(on ? null : place),
          };
        }),
      );
    }
    const { current } = this.tools;
    const shown = GALLERY.find((g) => g.key === shelf) ?? GALLERY[0];
    return tiles(
      shown.shows.map(([show]) => {
        const on = current?.kind === "show" && current.show === show;
        return {
          key: show,
          icon: SHOW_ICONS[show],
          text: translateText(`cheat_panel.show.${show}`),
          on,
          act: () =>
            on ? this.tools.drop() : this.tools.arm({ kind: "show", show }),
        };
      }),
    );
  }

  /** That place alone is heard, wherever the camera is. */
  private listen(place: Place | null): void {
    this.ambience = place;
    holdAmbience(place);
  }

  // ---------------------------------------------------------------- events

  private events(): TemplateResult {
    const { current } = this.tools;
    return group(
      translateText("cheat_panel.group.events"),
      html`${choices(
        translateText("cheat_panel.group.events"),
        [
          { value: false, text: translateText("cheat_panel.event_here") },
          { value: true, text: translateText("cheat_panel.event_anywhere") },
        ],
        this.anywhere,
        (anywhere) => {
          this.anywhere = anywhere;
          if (this.tools.current?.kind === "event") this.tools.drop();
        },
      )}
      ${this.running()}
      ${[true, false].map(
        (seasonal) =>
          html`<h4 class="ct-shelf">
              ${translateText(
                seasonal
                  ? "cheat_panel.events_seasonal"
                  : "cheat_panel.events_other",
              )}
            </h4>
            ${tiles(
              WORLD_EVENT_KINDS.filter(
                (k) => (WORLD_EVENTS[k].seasonal === true) === seasonal,
              ).map((event) => {
                const info = WORLD_EVENTS[event];
                const on = current?.kind === "event" && current.event === event;
                return {
                  key: info.key,
                  icon: EVENT_ICONS[info.key] ?? "globe",
                  text: eventName(event),
                  tone: info.positive === true ? ("good" as const) : undefined,
                  on,
                  act: () => this.event(event, on),
                };
              }),
            )}`,
      )}`,
    );
  }

  /** Those announced or raging: where, how long, and a way to end them. */
  private running(): TemplateResult | typeof nothing {
    const { desk } = this;
    const { game, place } = desk;
    const events = game.worldEvents.all();
    if (events.length === 0) return nothing;
    return sheet(
      events.map((e) => {
        const name = eventName(e.kind);
        const left = Math.max(0, Math.ceil((e.endAt - game.ticks()) / 10));
        return row(
          EVENT_ICONS[WORLD_EVENTS[e.kind].key] ?? "globe",
          name,
          translateText("cheat_panel.influence.left", {
            time: renderClock(left),
          }),
          html`<span class="ct-row-acts"
            >${
              e.radius === 0
                ? nothing
                : action(
                    "",
                    () => {
                      const at = eventCentre(game, e, game.ticks());
                      place.eventBus.emit(
                        new GoToPositionEvent(game.x(at), game.y(at)),
                      );
                    },
                    {
                      icon: "focus",
                      title: translateText("cheat_panel.go_see"),
                    },
                  )
            }
            ${action(
              "",
              () =>
                void desk.order(
                  { do: "event_end", event: e.id },
                  translateText("cheat_panel.influence.ended", { what: name }),
                ),
              {
                icon: "close",
                title: translateText("cheat_panel.influence.end"),
              },
            )}</span
          >`,
        );
      }),
    );
  }

  private event(event: WorldEventKind, armed: boolean): void {
    if (armed) return this.tools.drop();
    // One that hits the whole world has no place to choose.
    if (!this.anywhere && WORLD_EVENTS[event].radius > 0) {
      this.tools.arm({ kind: "event", event });
      return;
    }
    void this.desk.order(
      { do: "event", kind: event },
      translateText("cheat_panel.said.event", { name: eventName(event) }),
    );
  }

  // ----------------------------------------------------------------- globe

  private globe(): TemplateResult | typeof nothing {
    const { camera } = this.desk.place;
    if (!camera.hasGlobe()) return nothing;
    const up = camera.onGlobe();
    return group(
      translateText("cheat_panel.group.globe"),
      html`<p class="ct-lead">${translateText("cheat_panel.globe_lead")}</p>
        ${action(
          translateText(up ? "cheat_panel.globe_down" : "cheat_panel.globe_up"),
          () => {
            if (up) camera.leaveGlobe();
            else camera.riseToGlobe();
            this.requestUpdate();
          },
          { icon: up ? "map" : "globe" },
        )}`,
    );
  }

  // ----------------------------------------------------------------- light

  private light(): TemplateResult {
    const { hour } = ShowTab;
    const hold = (h: number | null) => {
      ShowTab.hour = h;
      holdSun(h);
      this.requestUpdate();
    };
    return group(
      translateText("cheat_panel.group.light"),
      sheet([
        html`<div class="ct-block">
          ${slider(
            translateText("cheat_panel.hour"),
            hour ?? 12,
            hour === null
              ? translateText("cheat_panel.hour_free")
              : translateText("cheat_panel.hour_at", { hour }),
            { min: 0, max: 23 },
            hold,
          )}
          ${
            hour === null
              ? nothing
              : action(
                  translateText("cheat_panel.hour_let_go"),
                  () => hold(null),
                  { icon: "replay" },
                )
          }
        </div>`,
        html`<div class="ct-block">
          <div class="ct-row-words">
            <b>${translateText("cheat_panel.style")}</b>
          </div>
          ${choices<Da>(
            translateText("cheat_panel.style"),
            DAS.map((da) => ({
              value: da,
              text: translateText(`sovnation.da.${da}_name`),
            })),
            this.da,
            (da) => {
              saveDa(da);
              this.da = da;
            },
          )}
        </div>`,
      ]),
    );
  }

  // ------------------------------------------------------------- interface

  private bare(): TemplateResult {
    return group(
      translateText("cheat_panel.group.bare"),
      html`<p class="ct-lead">${translateText("cheat_panel.bare_lead")}</p>
        ${action(
          translateText("cheat_panel.bare_button"),
          () => this.dispatchEvent(new Event("cheat-bare", { bubbles: true })),
          { icon: "camera", kind: "main" },
        )}`,
    );
  }
}
