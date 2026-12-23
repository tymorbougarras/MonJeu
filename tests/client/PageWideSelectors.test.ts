import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CLIENT = join(__dirname, "../../src/client");

function files(ending: RegExp): [string, string][] {
  return readdirSync(CLIENT, { recursive: true, encoding: "utf8" })
    .filter((name) => ending.test(name))
    .map((name) => [name, readFileSync(join(CLIENT, name), "utf8")]);
}

/**
 * The browser keeps one list of what any `:has()` may change. A single rule
 * whose list is "everything under it" makes each row added to a panel restyle
 * the whole page: 5 ms, a frame lost on a small PC.
 */
describe("rules with :has()", () => {
  it("never use Tailwind's group-has and peer-has, which end in `*`", () => {
    const users = files(/\.ts$/)
      .filter(([, text]) => /\b(group|peer|in)-has-/.test(text))
      .map(([name]) => name);
    expect(users).toEqual([]);
  });

  it("never reach for everything under what they watch", () => {
    const users = files(/\.css$/).flatMap(([name, text]) =>
      (text.match(/:has\([^{}]*\)\)?\s*>?\s*\*\s*[,{]/g) ?? []).map(
        (rule) => `${name}: ${rule}`,
      ),
    );
    expect(users).toEqual([]);
  });

  // Asked of the page itself, everything on it is "under what they watch".
  // PageClass.ts says the same with a class. The test panel's own two rules
  // only count while it is open: its class stands before them.
  it("are never asked of the page itself", () => {
    const users = files(/\.css$/).flatMap(([name, text]) =>
      (text.match(/(?:\bbody|:root|\bhtml)[^\s,{}>+~]*:has\(/g) ?? [])
        .filter((rule) => !rule.includes(".sov-cheats-docked:has("))
        .map((rule) => `${name}: ${rule}`),
    );
    expect(users).toEqual([]);
  });
});
