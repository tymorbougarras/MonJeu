import type { CheatPower, CheatWho } from "@sovnation/engine-api/Cheats";
import { CHEAT_POWERS } from "@sovnation/engine-api/Cheats";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { translateText } from "../../Utils";
import type { PlayerView } from "../../view";
import {
  forgetPreset,
  keepPreset,
  MAX_OWN_PRESETS,
  ownPresets,
  PRESET_ICONS,
  PRESETS,
  runOwnPreset,
  runPreset,
} from "../Presets";
import { CheatTab } from "./CheatTab";
import { action, choices, flip, group, readAmount, row, sheet } from "./parts";

const POWER_ICONS: Record<CheatPower, OfIconName> = {
  gold: "gold",
  troops: "army",
  unlock: "lock",
  instant: "bolt",
  ready: "clock",
  invincible: "shield",
};

/** Troops are kept ten times what the screen says. */
const TROOPS_SHOWN = 10;

/** "My country": the switches, the money, and whose country it is. */
@customElement("cheat-tab-me")
export class MeTab extends CheatTab {
  protected readonly beat = 5;

  @state() private naming = false;

  render() {
    const me = this.desk.me();
    // A country that has fallen first needs a way back.
    const fallen = me !== null && !me.isAlive();
    return html`
      ${fallen ? this.country(me) : nothing} ${this.presets()} ${this.powers()}
      ${me === null || fallen ? nothing : this.amounts(me)} ${this.freedoms()}
      ${me === null || fallen ? nothing : this.country(me)}
    `;
  }

  // --------------------------------------------------------------- presets

  private presets(): TemplateResult {
    const own = ownPresets();
    return group(
      translateText("cheat_panel.group.presets"),
      html`<div class="ct-presets">
          ${PRESETS.map(
            (name) =>
              html`<button
                type="button"
                class="ct-preset"
                data-preset=${name}
                title=${translateText(`cheat_panel.preset.${name}.hint`)}
                @click=${() => void runPreset(name, this.desk)}
              >
                <of-icon .name=${PRESET_ICONS[name]} .size=${20}></of-icon>
                <b>${translateText(`cheat_panel.preset.${name}.name`)}</b>
              </button>`,
          )}
        </div>
        ${
          own.length === 0
            ? nothing
            : html`<div class="ct-own">
                ${own.map(
                  (p) =>
                    html`<span class="ct-own-one">
                      <button
                        type="button"
                        @click=${() => runOwnPreset(p, this.desk)}
                      >
                        ${p.name}
                      </button>
                      <button
                        type="button"
                        title=${translateText("cheat_panel.preset.forget")}
                        aria-label=${translateText("cheat_panel.preset.forget")}
                        @click=${() => {
                          forgetPreset(p.id);
                          this.requestUpdate();
                        }}
                      >
                        <of-icon name="close" .size=${8}></of-icon>
                      </button>
                    </span>`,
                )}
              </div>`
        }
        ${this.naming ? this.nameField() : nothing}`,
      this.naming || own.length >= MAX_OWN_PRESETS
        ? nothing
        : action(
            translateText("cheat_panel.preset.keep"),
            () => (this.naming = true),
            { icon: "plus", kind: "quiet" },
          ),
    );
  }

  private nameField(): TemplateResult {
    const keep = (e: Event) => {
      e.preventDefault();
      const input = this.querySelector<HTMLInputElement>(".ct-name input");
      if (input !== null && input.value.trim() !== "") {
        keepPreset(input.value, this.desk);
        this.desk.say(translateText("cheat_panel.preset.kept"), "good");
      }
      this.naming = false;
    };
    return html`<form class="ct-name" @submit=${keep}>
      <input
        type="text"
        maxlength="40"
        autocomplete="off"
        placeholder=${translateText("cheat_panel.preset.name_it")}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          this.naming = false;
        }}
      />
      <button type="submit" class="ct-btn is-main">
        ${translateText("cheat_panel.preset.keep_it")}
      </button>
    </form>`;
  }

  protected updated(changed: Map<PropertyKey, unknown>): void {
    if (changed.has("naming") && this.naming) {
      this.querySelector<HTMLInputElement>(".ct-name input")?.focus();
    }
  }

  // ---------------------------------------------------------------- powers

  private powers(): TemplateResult {
    const who = (power: CheatPower) => [
      { value: null, text: translateText("cheat_panel.who.off") },
      {
        value: "me" as CheatWho,
        text: translateText("cheat_panel.who.me"),
        cheat: power === "unlock" || power === "instant" ? power : undefined,
      },
      {
        value: "nations" as CheatWho,
        text: translateText("cheat_panel.who.nations"),
      },
      { value: "all" as CheatWho, text: translateText("cheat_panel.who.all") },
    ];
    return group(
      translateText("cheat_panel.group.powers"),
      sheet(
        CHEAT_POWERS.map((power) => {
          const now = this.desk.cheats[power] ?? null;
          const name = translateText(`cheat_panel.power.${power}`);
          return row(
            POWER_ICONS[power],
            name,
            translateText(`cheat_panel.power_hint.${power}`),
            choices<CheatWho | null>(
              name,
              who(power),
              now,
              (w) => this.desk.setPower(power, w),
              "is-small",
            ),
            now === null ? "ct-power" : "ct-power is-on",
          );
        }),
      ),
    );
  }

  private freedoms(): TemplateResult {
    const { desk } = this;
    const { lawless, autoplay, noTruce } = desk.cheats;
    const said = (on: boolean, name: string) =>
      translateText(
        on ? "cheat_panel.switched_on.me" : "cheat_panel.switched_off",
        { name },
      );
    return group(
      translateText("cheat_panel.group.freedoms"),
      sheet([
        flip(
          "globe",
          translateText("cheat_panel.lawless"),
          translateText("cheat_panel.lawless_hint"),
          lawless === true,
          () =>
            desk.setRules(
              { ...desk.cheats, lawless: !lawless },
              said(!lawless, translateText("cheat_panel.lawless")),
            ),
        ),
        // Once it is over by itself, there is nothing left to lift.
        noTruce === true || desk.game.isSpawnImmunityActive()
          ? flip(
              "hourglass",
              translateText("cheat_panel.no_truce"),
              translateText("cheat_panel.no_truce_hint"),
              noTruce === true,
              () =>
                desk.setRules(
                  { ...desk.cheats, noTruce: !noTruce },
                  said(!noTruce, translateText("cheat_panel.no_truce")),
                ),
            )
          : nothing,
        flip(
          "player-type",
          translateText("cheat_panel.autoplay"),
          translateText("cheat_panel.autoplay_hint"),
          autoplay === true,
          () =>
            desk.setRules(
              { ...desk.cheats, autoplay: !autoplay },
              said(!autoplay, translateText("cheat_panel.autoplay")),
            ),
        ),
      ]),
    );
  }

  // --------------------------------------------------------------- amounts

  private amounts(me: PlayerView): TemplateResult {
    return group(
      translateText("cheat_panel.group.amounts"),
      sheet([
        amountRow({
          key: "gold",
          now: renderNumber(me.gold()),
          steps: [1e6, 1e7, 1e8],
          add: (n) => this.desk.giveGold(me, n),
          set: (n) => this.desk.giveGold(me, n, true),
          bad: () => this.misread(),
        }),
        amountRow({
          key: "troops",
          now: renderTroops(me.troops()),
          steps: [1e5, 1e6, 1e7],
          add: (n) => this.desk.setTroops(me, me.troops() + n * TROOPS_SHOWN),
          set: (n) => this.desk.setTroops(me, n * TROOPS_SHOWN),
          bad: () => this.misread(),
        }),
      ]),
    );
  }

  private misread(): void {
    this.desk.say(translateText("cheat_panel.misread"), "bad");
  }

  // --------------------------------------------------------------- country

  private country(me: PlayerView): TemplateResult {
    const { desk, tools, picks } = this;
    const target = desk.player(picks.country);
    const other = target === me ? null : target;
    const another = html`<div class="ct-block">
      <div class="ct-row-words">
        <b>${translateText("cheat_panel.play_as")}</b>
        <span>${translateText("cheat_panel.play_as_hint")}</span>
      </div>
      <cheat-country
        .desk=${desk}
        .tools=${tools}
        .label=${translateText("cheat_panel.play_as")}
        .value=${other?.id() ?? null}
        .except=${me.id()}
        .take=${(id: string | null) => this.pick({ country: id })}
      ></cheat-country>
      ${action(
        other === null
          ? translateText("cheat_panel.play_as_button")
          : translateText("cheat_panel.play_as_name", {
              name: other.displayName(),
            }),
        () => other !== null && void desk.playAs(other),
        { icon: "swap-country", kind: "main", disabled: other === null },
      )}
    </div>`;
    const back = html`<div class="ct-block">
      <div class="ct-row-words">
        <b>${translateText("cheat_panel.revive")}</b>
        <span>
          ${translateText(
            me.isAlive()
              ? "cheat_panel.revive_alive_hint"
              : "cheat_panel.revive_hint",
          )}
        </span>
      </div>
      <div class="ct-actions">
        ${
          me.isAlive()
            ? nothing
            : action(
                translateText("cheat_panel.revive_home"),
                () => void desk.revive(),
                { icon: "heart", kind: "main" },
              )
        }
        ${action(
          translateText("cheat_panel.revive_there"),
          () => tools.arm({ kind: "revive" }),
          { icon: "place", on: tools.current?.kind === "revive" },
        )}
      </div>
    </div>`;
    return group(
      translateText("cheat_panel.group.country"),
      sheet(me.isAlive() ? [another, back] : [back, another]),
    );
  }
}

export interface AmountRow {
  key: "gold" | "troops";
  now: string;
  /** What each button adds. */
  steps: readonly number[];
  add: (n: number) => void;
  set: (n: number) => void;
  /** The text typed is no amount. */
  bad: () => void;
}

/** A round amount without its decimals: 10M. */
const short = (n: number) => (n >= 1e6 ? `${n / 1e6}M` : `${n / 1e3}K`);

/** What a country has, buttons to give it more, and a field for any amount. */
export function amountRow(a: AmountRow): TemplateResult {
  const send = (e: Event) => {
    e.preventDefault();
    const form = e.currentTarget as HTMLFormElement;
    const input = form.querySelector("input");
    if (input === null || input.value.trim() === "") return;
    const amount = readAmount(input.value);
    if (amount === null) return a.bad();
    a.set(amount);
    input.value = "";
    input.blur();
  };
  // Test scripts press the old panel's two: 10 M of gold, 1 M of troops.
  const legacy = a.key === "gold" ? 1e7 : 1e6;
  return html`<div class="ct-amount" data-amount=${a.key}>
    <i class="ct-badge">
      <of-icon
        .name=${a.key === "gold" ? "gold" : "army"}
        .size=${14}
      ></of-icon>
    </i>
    <div class="ct-amount-now">
      <span>${translateText(`cheat_panel.amount.${a.key}`)}</span>
      <b class="da-num">${a.now}</b>
    </div>
    <div class="ct-amount-add">
      ${a.steps.map((n) =>
        action(`+${short(n)}`, () => a.add(n), {
          cheat: n === legacy ? a.key : undefined,
          title: translateText(`cheat_panel.amount.give_${a.key}`, {
            amount: short(n),
          }),
        }),
      )}
    </div>
    <form class="ct-amount-set" @submit=${send}>
      <input
        type="text"
        autocomplete="off"
        spellcheck="false"
        aria-label=${translateText(`cheat_panel.amount.${a.key}`)}
        placeholder=${translateText("cheat_panel.amount.example")}
      />
      <button type="submit" class="ct-btn">
        ${translateText("cheat_panel.amount.set")}
      </button>
    </form>
  </div>`;
}
