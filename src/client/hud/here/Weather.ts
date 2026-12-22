import {
  WORLD_EVENTS,
  type WorldEventInfo,
  type WorldEventKind,
} from "@sovnation/engine-lib/game/WorldEvents";
import type { OfIconName } from "../../components/OfIcon";
import { renderDecimal, renderPercent } from "../../Utils";
import { line, say, type Line, type Look } from "./Look";

const ICONS: Readonly<Record<string, OfIconName>> = {
  pirates: "skull",
  sea_storm: "storm",
  hurricane: "hurricane",
  heatwave: "heat",
  drought: "drought",
  flood: "flood",
  great_cold: "cold",
  earthquake: "quake",
  volcano: "cloud",
  forest_fire: "fire-wild",
  resource_boom: "trend-up",
  epidemic: "virus",
  port_strike: "megaphone",
  tsunami: "waves",
  sandstorm: "wind",
  sea_ice: "snowflake",
  coup: "megaphone",
  new_deposit: "diamond",
  locusts: "beetle",
};

/** The disasters and the windfalls that reach this spot, and what they do. */
export function eventLines({ game, log, tile }: Look): {
  lines: Line[];
  more: Line[];
} {
  const lines: Line[] = [];
  const more: Line[] = [];
  for (const { kind, endAt } of log?.eventsAt(tile) ?? []) {
    const info = WORLD_EVENTS[kind as WorldEventKind];
    if (info === undefined) continue;
    const icon = ICONS[info.key] ?? "warning";
    const left = Math.max(1, Math.ceil((endAt - game.ticks()) / 10));
    lines.push(
      line(
        icon,
        `event.${info.key}`,
        {},
        {
          tone: info.positive === true ? "good" : "bad",
          left,
        },
      ),
    );
    const does = effectsOf(info);
    if (does.length > 0) more.push({ icon: "info", text: does.join(", ") });
  }
  return { lines, more };
}

/** What an event does, from its own figures, in a few words each. */
export function effectsOf(info: WorldEventInfo): string[] {
  const does: string[] = [];
  const percent = (share: number) => renderPercent(Math.round(share * 100));
  const { incomeLoss = 0, regenLoss, troopLoss, armySpeed } = info;
  if (incomeLoss > 0) does.push(say("does.gold", { n: percent(incomeLoss) }));
  if (incomeLoss < 0) {
    does.push(say("does.more_gold", { n: percent(-incomeLoss) }));
  }
  if (info.resourceBoost !== undefined) {
    does.push(
      say("does.sites", { times: renderDecimal(info.resourceBoost, 1) }),
    );
  }
  if (regenLoss !== undefined) {
    does.push(say("does.recruits", { n: percent(regenLoss) }));
  }
  if (troopLoss !== undefined) {
    does.push(say("does.soldiers", { n: percent(troopLoss) }));
  }
  if (armySpeed !== undefined) {
    does.push(say("does.march", { times: renderDecimal(1 / armySpeed, 1) }));
  }
  if (info.groundsAir === true) does.push(say("does.planes"));
  if (info.closesPorts === true) does.push(say("does.ports"));
  if (info.shipDamage !== undefined) does.push(say("does.ships"));
  if (info.tradeShipLossOdds !== undefined) does.push(say("does.merchants"));
  if (info.transportLoss !== undefined) does.push(say("does.boats"));
  return does;
}

/** What falls from the sky: only to be looked at, and so it says. */
export function skyLines({ view, x, y }: Look): Line[] {
  const sky = view?.skyAt(x, y) ?? null;
  if (sky === null) return [];
  if (sky.falls !== "none") {
    const icon = ({ rain: "rain", snow: "snow", storm: "storm" } as const)[
      sky.falls
    ];
    return [line(icon, `sky.${sky.falls}`, {}, { tone: "quiet" })];
  }
  if (sky.aurora) return [line("sparkle", "sky.aurora", {}, { tone: "quiet" })];
  return [];
}
