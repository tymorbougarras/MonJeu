import { WORLD_EVENTS } from "@sovnation/engine-lib/game/WorldEvents";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

// The corner card builds its keys (`here.${key}`), so the check of every other
// text of the game sees none of them: this one does.
const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "src/client/hud");
const files = [
  ...fs.readdirSync(path.join(dir, "here")).map((f) => `here/${f}`),
  "WonderCard.ts",
  "layers/PlayerInfoOverlay.ts",
];
const code = files
  .map((f) => fs.readFileSync(path.join(dir, f), "utf8"))
  .join("\n");

const flat = (node: object, at = ""): string[] =>
  Object.entries(node).flatMap(([k, v]) =>
    typeof v === "object" ? flat(v, `${at}${k}.`) : [`${at}${k}`],
  );
const keysOf = (lang: string): string[] =>
  flat(
    JSON.parse(
      fs.readFileSync(path.join(root, `resources/lang/${lang}.json`), "utf8"),
    ).here,
  );

describe("the texts of the corner card", () => {
  const en = keysOf("en");

  test("are the same in both languages", () => {
    expect(keysOf("fr").sort()).toEqual([...en].sort());
  });

  test("are all there", () => {
    // line("icon", "group.name" and say("group.name"
    const asked = [...code.matchAll(/"([a-z_]+\.[a-z_]+)"/g)].map(
      ([, key]) => key,
    );
    const groups = new Set(en.map((k) => k.split(".")[0]));
    const missing = asked.filter(
      (key) =>
        groups.has(key.split(".")[0]) &&
        !en.includes(key) &&
        !code.includes(`translateText("${key}"`),
    );
    expect([...new Set(missing)]).toEqual([]);
  });

  test("have one for each event of the world", () => {
    for (const { key, water } of Object.values(WORLD_EVENTS)) {
      expect(en).toContain(`event.${key}`);
      if (water === "dry") expect(en).toContain("event.dry_river");
    }
  });

  test("are all used", () => {
    // Either whole in the code, or its group before a part worked out.
    const unused = en.filter((key) => {
      if (code.includes(`"${key}"`)) return false;
      const [group, name] = [
        key.slice(0, key.lastIndexOf(".")),
        key.slice(key.lastIndexOf(".") + 1),
      ];
      return !(
        code.includes(`\`${group}.\${`) ||
        code.includes(`\`\${words}.${name}\``) ||
        code.includes(`\`\${words}.${name.split("_")[0]}`) ||
        code.includes(`\`${group}.${name.split("_")[0]}_\${`) ||
        new RegExp(
          `\`${group}\\.\\$\\{[^\`]*\\}_${name.split("_").pop()}`,
        ).test(code)
      );
    });
    expect(unused).toEqual([]);
  });
});
