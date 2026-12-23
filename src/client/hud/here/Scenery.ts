import { renderDuration } from "../../Utils";
import { line, say, type Line, type Look, type Sheet } from "./Look";
import { whereIs } from "./Where";

/** An animal is small, and it moves: this close to its middle (tiles). */
const BEAST_REACH = 0.8;

/** The animal under the cursor: what it is, how many, what they do. */
export function beastAt(look: Look): Sheet | null {
  const { game, view, x, y, scale, tile } = look;
  const reach = Math.max(BEAST_REACH, 7 / Math.max(scale, 1e-3));
  const seen = view?.beastAt(x, y, reach) ?? null;
  if (seen === null) return null;
  const { kind, does, n } = seen;
  const count = Math.max(1, n);
  return {
    key: `beast-${kind}`,
    icon: "paw",
    title: say(`beast.${kind}`, { n: count }),
    owner: null,
    where: whereIs(game, tile),
    lines: [
      line(
        does === "flee" ? "warning" : does === "dead" ? "skull" : "leaf",
        `does_beast.${does}`,
        { n: does === "dead" ? 1 : count },
        { tone: does === "flee" ? "warn" : undefined },
      ),
    ],
    more: [
      does === "dead" ? line("info", "beast_dead") : line("info", "beast_war"),
    ],
  };
}

/** Houses, the stone of a battle, the marks a war left on the ground. */
export function standingAt(look: Look): Sheet | null {
  const { game, view, x, y, tile } = look;
  const seen = view?.standingAt(x, y) ?? null;
  const where = whereIs(game, tile);
  if (seen?.what === "memorial") {
    return {
      ...{ key: "memorial", icon: "stone", title: say("memorial.title") },
      ...{ owner: null, where },
      lines: [],
      more: [line("info", "memorial.why")],
    };
  }
  if (seen?.what === "house") {
    const { harm, back, why, since } = seen;
    const lines: Line[] = [];
    const more: Line[] = [];
    if (harm === "none") lines.push(line("check", "house.none"));
    else {
      lines.push(
        line(
          harm === "rebuilding" ? "build" : "ruin",
          `house.${harm}`,
          {},
          { tone: harm === "rebuilding" ? undefined : "warn" },
        ),
      );
      if (back === null) lines.push(line("info", "house.never"));
      else if (why === "front") lines.push(line("sword", "house.front"));
      else if (back > 0) {
        lines.push(
          line(
            "wrench",
            why === "works" ? "house.works" : "house.peace",
            {},
            {
              left: Math.ceil(back),
            },
          ),
        );
      }
      if (since !== undefined) {
        const ago = game.ticks() / 10 - since;
        if (ago > 0) {
          more.push(
            line("clock", "house.since", {
              ago: renderDuration(Math.max(1, Math.round(ago))),
            }),
          );
        }
      }
      more.push(line("info", "house.only_looks"));
    }
    return {
      key: `house-${harm}`,
      icon: harm === "ruined" ? "ruin" : "house",
      title: say("house.title"),
      ...{ owner: null, where, lines, more },
    };
  }
  return null;
}

/** Craters, dust and trenches: told with the ground they are on. */
export function traceLines({ game, view, x, y }: Look): Line[] {
  const trace = view?.traceAt(x, y) ?? null;
  if (trace === null) return [];
  if (trace.fresh) {
    return [line("trench", `trace.${trace.mark}_now`, {}, { tone: "warn" })];
  }
  const ago = Math.max(1, Math.round((game.ticks() - trace.since) / 10));
  return [line("trench", `trace.${trace.mark}`, { ago: renderDuration(ago) })];
}
