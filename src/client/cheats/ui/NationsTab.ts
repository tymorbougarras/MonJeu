import {
  CHEAT_ATTACKS,
  CHEAT_PACTS,
  type CheatAttack,
  type CheatPact,
  type NationMind,
  type NationMindShadow,
} from "@sovnation/engine-api/Cheats";
import {
  Difficulty,
  type PlayerID,
  PlayerType,
} from "@sovnation/engine-api/game/GameTypes";
import {
  INFLUENCE_KINDS,
  type InfluenceKind,
} from "@sovnation/engine-api/game/Influences";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { BUILD_CATEGORIES, influenceIcon } from "../../hud/BuildCategories";
import { peaceReason } from "../../hud/PeaceText";
import { GoToPlayerEvent } from "../../TransformHandler";
import { renderClock, renderPercent, translateText } from "../../Utils";
import type { PlayerView } from "../../view";
import { unitIcon, unitName } from "../UnitFaces";
import { CheatTab } from "./CheatTab";
import { countryMark } from "./CountryPick";
import { amountRow } from "./MeTab";
import {
  action,
  choices,
  empty,
  flip,
  group,
  row,
  sheet,
  slider,
  tiles,
} from "./parts";
import type { Picks } from "./Picks";

const ATTACK_ICONS: Record<CheatAttack, OfIconName> = {
  attack: "sword",
  atom: "atom-bomb",
  hydrogen: "hydrogen-bomb",
  mirv: "mirv",
  emp: "emp-missile",
  salvo: "salvo",
  bombers: "bomber",
  landing: "landing",
  assault: "assault",
  blockade: "embargo",
};
/** These send troops; the others so many bombs, ships or planes. */
const WITH_TROOPS: ReadonlySet<CheatAttack> = new Set([
  "attack",
  "landing",
  "assault",
]);

/** One at a time: nothing to set. */
const SINGLE: ReadonlySet<CheatAttack> = new Set(["mirv", "emp"]);

const PACT_ICONS: Record<CheatPact, OfIconName> = {
  war: "sword",
  peace: "peace",
  alliance: "alliance",
  betray: "traitor",
  offer: "chat",
};

/** Sums that can be put on a head: far more than a game can pay for. */
const BOUNTIES = [
  ...[100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000],
  ...[10_000_000, 25_000_000, 50_000_000, 100_000_000],
] as const;

/** In the order of the build bar. */
const INFLUENCES: readonly InfluenceKind[] =
  BUILD_CATEGORIES.find((c) => c.key === "influence")?.orders?.map(
    (o) => o.kind,
  ) ?? INFLUENCE_KINDS;

const TROOPS_SHOWN = 10;

/** "The nations": all of them at once, then one of them in detail. */
@customElement("cheat-tab-nations")
export class NationsTab extends CheatTab {
  protected readonly beat = 5;

  @state() private mind: NationMind | null = null;
  private readFor: PlayerID | null = null;

  connectedCallback(): void {
    super.connectedCallback();
    this.read();
  }

  protected onBeat(): void {
    this.read();
  }

  /** Asks the engine what goes on in the chosen country. */
  private read(): void {
    const p = this.chosen();
    if (p === null) {
      this.mind = null;
      this.requestUpdate();
      return;
    }
    const id = p.id();
    this.readFor = id;
    this.desk.game.worker
      .nationMind(p.smallID())
      .then((mind) => {
        if (this.readFor === id) this.mind = mind;
      })
      .catch(() => {
        // The engine is busy or gone: the next beat asks again.
      });
  }

  /** The country chosen, else the biggest neighbour of the ranking. */
  private chosen(): PlayerView | null {
    const kept = this.desk.player(this.picks.country);
    if (kept !== null) return kept;
    const me = this.desk.me();
    return (
      this.desk
        .countries()
        .find((p) => p !== me && p.type() === PlayerType.Nation) ?? null
    );
  }

  private choose = (id: PlayerID | null): void => {
    this.mind = null;
    this.pick({ country: id });
    this.read();
    if (this.tools.current?.kind === "attack") this.hold();
    else if (this.tools.current?.kind === "influence") this.holdInfluence();
  };

  render() {
    const p = this.chosen();
    return html`
      ${this.everyone()}
      ${group(
        translateText("cheat_panel.group.one_country"),
        html`<cheat-country
          .desk=${this.desk}
          .tools=${this.tools}
          .label=${translateText("cheat_panel.group.one_country")}
          .value=${p?.id() ?? null}
          .take=${this.choose}
        ></cheat-country>`,
      )}
      ${
        p === null
          ? empty(translateText("cheat_panel.no_country_found"))
          : html`${this.portrait(p)} ${this.orders(p)} ${this.influences(p)}
            ${this.pacts(p)} ${this.gifts(p)}`
      }
    `;
  }

  // -------------------------------------------------------------- everyone

  private everyone(): TemplateResult {
    const { desk } = this;
    const { frozen, aggro } = desk.cheats;
    const difficulty = desk.game.config().gameConfig().difficulty;
    return group(
      translateText("cheat_panel.group.all_nations"),
      sheet([
        flip(
          "snowflake",
          translateText("cheat_panel.freeze_all"),
          translateText("cheat_panel.freeze_all_hint"),
          frozen === "all",
          () => desk.setFrozen(frozen === "all" ? null : "all"),
        ),
        html`<div class="ct-block">
          <div class="ct-row-words">
            <b>${translateText("cheat_panel.aggro_title")}</b>
          </div>
          ${choices<"nobody" | "everyone" | null>(
            translateText("cheat_panel.aggro_title"),
            [
              { value: null, text: translateText("cheat_panel.aggro.normal") },
              {
                value: "nobody",
                text: translateText("cheat_panel.aggro.nobody"),
              },
              {
                value: "everyone",
                text: translateText("cheat_panel.aggro.everyone"),
              },
            ],
            aggro ?? null,
            (a) =>
              desk.setRules(
                { ...desk.cheats, aggro: a ?? undefined },
                translateText(`cheat_panel.aggro.${a ?? "normal"}_done`),
              ),
          )}
        </div>`,
        html`<div class="ct-block">
          <div class="ct-row-words">
            <b>${translateText("cheat_panel.difficulty_title")}</b>
          </div>
          ${choices<Difficulty>(
            translateText("cheat_panel.difficulty_title"),
            Object.values(Difficulty).map((d) => ({
              value: d,
              text: translateText(`difficulty.${d.toLowerCase()}`),
            })),
            difficulty,
            (d) => desk.setDifficulty(d),
          )}
        </div>`,
      ]),
    );
  }

  // --------------------------------------------------------------- one of them

  private portrait(p: PlayerView): TemplateResult {
    const { desk, mind } = this;
    const me = desk.me();
    const frozen = desk.isFrozen(p.id());
    const thinks = mind?.thinks ?? null;
    const facts: [string, string][] = [
      [translateText("cheat_panel.fact.gold"), renderNumber(p.gold())],
      [
        translateText("cheat_panel.fact.troops"),
        mind === null
          ? renderTroops(p.troops())
          : `${renderTroops(p.troops())} / ${renderTroops(mind.maxTroops)}`,
      ],
      [
        translateText("cheat_panel.fact.growth"),
        mind === null ? "…" : `+${renderTroops(mind.troopRate)}/s`,
      ],
      [translateText("cheat_panel.fact.land"), renderNumber(p.numTilesOwned())],
    ];
    return sheet([
      html`<div class="ct-unit">
        ${countryMark(p)}
        <div class="ct-row-words">
          <b>${p.displayName()}</b>
          <span>${this.kindOf(p, mind)}</span>
        </div>
        ${action("", () => desk.place.eventBus.emit(new GoToPlayerEvent(p)), {
          icon: "focus",
          title: translateText("cheat_panel.go_see"),
        })}
        ${
          p === me
            ? nothing
            : action("", () => void desk.playAs(p), {
                icon: "swap-country",
                title: translateText("cheat_panel.play_as_name", {
                  name: p.displayName(),
                }),
              })
        }
      </div>`,
      html`<dl class="ct-facts">
        ${facts.map(
          ([name, value]) =>
            html`<div>
              <dt>${name}</dt>
              <dd>${value}</dd>
            </div>`,
        )}
      </dl>`,
      mind === null || mind.units.length === 0
        ? nothing
        : html`<div class="ct-fleet">
            ${mind.units.map(
              (u) =>
                html`<span title=${unitName(u.type)}>
                  <of-icon .name=${unitIcon(u.type)} .size=${12}></of-icon>
                  ${u.count}
                </span>`,
            )}
          </div>`,
      thinks === null ? nothing : this.thoughts(thinks),
      p === me
        ? nothing
        : flip(
            "snowflake",
            translateText("cheat_panel.freeze_one"),
            translateText("cheat_panel.freeze_one_hint"),
            frozen,
            () => desk.toggleFrozen(p.id()),
          ),
    ]);
  }

  private kindOf(p: PlayerView, mind: NationMind | null): string {
    if (p === this.desk.me()) return translateText("cheat_panel.you");
    if (p.type() === PlayerType.Bot) return translateText("cheat_panel.tribe");
    const thinks = mind?.thinks;
    if (!thinks) return translateText("cheat_panel.nation");
    const temper = translateText(
      `cheat_panel.temper.${thinks.temperament.toLowerCase()}`,
    );
    return thinks.power
      ? `${translateText("cheat_panel.great_power")} · ${temper}`
      : temper;
  }

  private nameOf(smallID: number): string {
    const p = this.desk.game.playerBySmallID(smallID);
    return p.isPlayer() ? (p as PlayerView).displayName() : "";
  }

  /** What a nation has in mind, in sentences. */
  private thoughts(t: NonNullable<NationMind["thinks"]>): TemplateResult {
    const name = (smallID: number) => this.nameOf(smallID);
    const lines: string[] = [];
    const wars = t.views.filter((v) => v.atWar);
    lines.push(
      wars.length === 0
        ? translateText("cheat_panel.mind.no_war")
        : translateText("cheat_panel.mind.at_war", {
            names: wars.map((v) => name(v.player)).join(", "),
          }),
    );
    const grudge = t.views.find((v) => !v.atWar && v.grudge > 0.15);
    if (grudge !== undefined) {
      lines.push(
        translateText("cheat_panel.mind.grudge", {
          name: name(grudge.player),
        }),
      );
    }
    const fear = [...t.views].sort((a, b) => b.fear - a.fear)[0];
    if (fear !== undefined && fear.fear > 0.3) {
      lines.push(
        translateText("cheat_panel.mind.fears", { name: name(fear.player) }),
      );
    }
    lines.push(
      t.saving === null
        ? translateText("cheat_panel.mind.no_saving")
        : translateText("cheat_panel.mind.saving", {
            unit: unitName(t.saving.unit),
            price: renderNumber(t.saving.price),
          }),
    );
    if (t.tired > 0.5) lines.push(translateText("cheat_panel.mind.tired"));
    if (t.peace !== null) {
      lines.push(
        translateText(
          t.peace.accept
            ? "cheat_panel.mind.peace_yes"
            : "cheat_panel.mind.peace_no",
          { reason: peaceReason(t.peace.reason) },
        ),
      );
    }
    return html`<div class="ct-mind">
      <h4>${translateText("cheat_panel.mind.title")}</h4>
      <ul>
        ${lines.map((l) => html`<li>${l}</li>`)}
      </ul>
    </div>`;
  }

  // ---------------------------------------------------------------- orders

  private orders(p: PlayerView): TemplateResult {
    const { attack, share, salvo } = this.picks;
    const armed = this.tools.current?.kind === "attack";
    return group(
      translateText("cheat_panel.group.orders"),
      html`${tiles(
          CHEAT_ATTACKS.map((a) => ({
            key: a,
            icon: ATTACK_ICONS[a],
            text: translateText(`cheat_panel.attack.${a}`),
            on: armed && attack === a,
            act: () => {
              if (armed && attack === a) return this.tools.drop();
              this.aim(p, { attack: a });
            },
          })),
          "is-three",
        )}
        ${
          SINGLE.has(attack)
            ? nothing
            : sheet([
                html`<div class="ct-block">
                  ${
                    WITH_TROOPS.has(attack)
                      ? slider(
                          translateText("cheat_panel.troops_sent"),
                          Math.round(share * 100),
                          `${renderPercent(share * 100)} · ${renderTroops(p.troops() * share)}`,
                          { min: 5, max: 100, step: 5 },
                          (n) => this.tune({ share: n / 100 }),
                        )
                      : slider(
                          translateText(`cheat_panel.attack_count.${attack}`),
                          salvo,
                          `× ${salvo}`,
                          { min: 1, max: 20 },
                          (n) => this.tune({ salvo: n }),
                        )
                  }
                </div>`,
              ])
        }
        <p class="ct-lead">
          ${translateText(
            armed ? "cheat_panel.orders_armed" : "cheat_panel.orders_lead",
            { name: p.displayName() },
          )}
        </p>`,
    );
  }

  private aim(p: PlayerView, some: Partial<Picks>): void {
    this.pick({ ...some, country: p.id() });
    this.hold();
  }

  private tune(some: Partial<Picks>): void {
    this.pick(some);
    if (this.tools.current?.kind === "attack") this.hold();
  }

  private hold(): void {
    const p = this.chosen();
    if (p === null) return this.tools.drop();
    const { attack, share, salvo } = this.picks;
    this.tools.arm({
      kind: "attack",
      player: p.id(),
      attack,
      share,
      count: SINGLE.has(attack) ? 1 : salvo,
    });
  }

  // ------------------------------------------------------------- influence

  /** What it does in the shadows, by an order, and what goes on there. */
  private influences(p: PlayerView): TemplateResult {
    const { influence, bounty } = this.picks;
    const armed = this.tools.current?.kind === "influence";
    const at = Math.max(0, BOUNTIES.indexOf(bounty as (typeof BOUNTIES)[0]));
    const shadows = this.mind?.shadows ?? [];
    return group(
      translateText("build_category.influence"),
      html`${tiles(
          INFLUENCES.map((kind) => ({
            key: `influence_${kind}`,
            icon: influenceIcon(kind),
            text: translateText(`influence.brief.${kind}`),
            on: armed && influence === kind,
            act: () => this.influence(p, kind),
          })),
          "is-three",
        )}
        ${
          armed && influence === "bounty"
            ? sheet([
                html`<div class="ct-block">
                  ${slider(
                    translateText("cheat_panel.influence.bounty"),
                    at,
                    renderNumber(BOUNTIES[at]),
                    { min: 0, max: BOUNTIES.length - 1 },
                    (n) => {
                      this.pick({ bounty: BOUNTIES[n] });
                      this.holdInfluence();
                    },
                  )}
                </div>`,
              ])
            : nothing
        }
        <p class="ct-lead">
          ${translateText(
            !armed
              ? "cheat_panel.influence.lead"
              : influence === "guerrilla" || influence === "mercenaries"
                ? `cheat_panel.influence.armed_${influence}`
                : "cheat_panel.influence.armed",
            { name: p.displayName() },
          )}
        </p>
        ${
          shadows.length === 0
            ? nothing
            : sheet(shadows.map((s) => this.shadow(s)))
        }`,
    );
  }

  private influence(p: PlayerView, kind: InfluenceKind): void {
    const { tools } = this;
    if (kind === "mobilization") {
      if (tools.current?.kind === "influence") tools.drop();
      tools.cast({ player: p.id(), influence: kind, gold: 0 }, null);
      return;
    }
    const held = tools.current?.kind === "influence";
    if (held && this.picks.influence === kind) return tools.drop();
    this.pick({ influence: kind, country: p.id() });
    this.holdInfluence();
  }

  private holdInfluence(): void {
    const p = this.chosen();
    if (p === null) return this.tools.drop();
    const { influence, bounty } = this.picks;
    this.tools.arm({
      kind: "influence",
      player: p.id(),
      influence,
      gold: bounty,
    });
  }

  /** One under way: what, on whom, by whom, and a way to end it. */
  private shadow(s: NationMindShadow): TemplateResult {
    const { desk } = this;
    const what = translateText(`influence.name.${s.kind}`);
    const time = renderClock(
      Math.max(0, Math.ceil((s.until - desk.game.ticks()) / 10)),
    );
    const own = s.kind === "mobilization";
    return row(
      influenceIcon(s.kind),
      own
        ? what
        : translateText("cheat_panel.influence.on", {
            what,
            name: this.nameOf(s.on),
          }),
      translateText(`cheat_panel.influence.${own ? "left" : "by"}`, {
        name: this.nameOf(s.by),
        time,
      }),
      action(
        "",
        () =>
          void desk.order(
            { do: "influence_end", influence: s.id },
            translateText("cheat_panel.influence.ended", { what }),
          ),
        { icon: "close", title: translateText("cheat_panel.influence.end") },
      ),
    );
  }

  // ----------------------------------------------------------------- pacts

  private pacts(p: PlayerView): TemplateResult {
    const { desk, tools, picks } = this;
    const me = desk.me();
    const kept = desk.player(picks.other);
    const other = kept !== null && kept !== p ? kept : p === me ? null : me;
    const send = (pact: CheatPact) => () => {
      if (other === null) return;
      void desk.order(
        { do: "pact", a: p.id(), b: other.id(), pact },
        translateText(`cheat_panel.pact.${pact}_done`, {
          a: p.displayName(),
          b: other.displayName(),
        }),
      );
    };
    return group(
      translateText("cheat_panel.group.pacts"),
      html`<cheat-country
          .desk=${desk}
          .tools=${tools}
          .label=${translateText("cheat_panel.group.pacts")}
          .value=${other?.id() ?? null}
          .except=${p.id()}
          .take=${(id: PlayerID | null) => this.pick({ other: id })}
        ></cheat-country>
        ${tiles(
          CHEAT_PACTS.map((pact) => ({
            key: pact,
            icon: PACT_ICONS[pact],
            text: translateText(`cheat_panel.pact.${pact}`),
            tone:
              pact === "war" || pact === "betray"
                ? ("bad" as const)
                : ("good" as const),
            disabled: other === null,
            act: send(pact),
          })),
          "is-five",
        )}`,
    );
  }

  private gifts(p: PlayerView): TemplateResult {
    const bad = () =>
      this.desk.say(translateText("cheat_panel.misread"), "bad");
    return group(
      translateText("cheat_panel.group.gifts"),
      sheet([
        amountRow({
          key: "gold",
          now: renderNumber(p.gold()),
          steps: [1e6, 1e7, 1e8],
          add: (n) => this.desk.giveGold(p, n),
          set: (n) => this.desk.giveGold(p, n, true),
          bad,
        }),
        amountRow({
          key: "troops",
          now: renderTroops(p.troops()),
          steps: [1e5, 1e6, 1e7],
          add: (n) => this.desk.setTroops(p, p.troops() + n * TROOPS_SHOWN),
          set: (n) => this.desk.setTroops(p, n * TROOPS_SHOWN),
          bad,
        }),
        p.isAlive()
          ? nothing
          : row("warning", translateText("cheat_panel.dead_country"), "", ""),
      ]),
    );
  }
}
