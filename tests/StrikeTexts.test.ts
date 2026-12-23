import fs from "fs";
import type { Expression, Node, ObjectExpression } from "oxc-parser";
import path from "path";
import { forEachChild, isStringLiteral, parseSource } from "./util/sourceAst";

/**
 * SovNation: a line of the Operations board, of the tag beside the pointer or
 * of a refusal is named by a short key, joined to its family's prefix only
 * when it is drawn: a missing text shows as a raw key, and no other test sees
 * it. Every one the code can name must be there, in English and in French.
 */
const ROOT = path.join(__dirname, "..");
const STATUS = "strikes.status";
const AIM = "strikes.aim";
/** A line under one of these names is read in that family. */
const PROPERTIES: Record<string, string> = {
  note: STATUS,
  title: AIM,
  detail: AIM,
  warning: AIM,
  refusal: "refusal",
};
/** These helpers take the key first. */
const HELPERS: Record<string, string> = {
  ready: STATUS,
  wait: STATUS,
  no: "refusal",
};
/** What these functions return is one line of that family. */
const RETURNS: Record<string, string> = {
  hitWarning: AIM,
  supportWarning: AIM,
  influenceRefusal: "refusal",
  wingFor: "refusal",
};

/** Every value of an expression that is known as it stands. */
function strings(node: Expression): string[] {
  if (isStringLiteral(node)) return [node.value];
  if (node.type === "ConditionalExpression") {
    return [...strings(node.consequent), ...strings(node.alternate)];
  }
  return [];
}

/** The keys of a line written in place; none when it brings its own text. */
function lineKeys(object: ObjectExpression): string[] {
  const keys: string[] = [];
  for (const p of object.properties) {
    if (p.type !== "Property" || p.key.type !== "Identifier") continue;
    if (p.key.name === "text") return [];
    if (p.key.name === "key") keys.push(...strings(p.value));
  }
  return keys.filter((k) => k !== "");
}

function objects(node: Node): ObjectExpression[] {
  if (node.type === "ObjectExpression") return [node];
  if (node.type === "ConditionalExpression") {
    return [...objects(node.consequent), ...objects(node.alternate)];
  }
  return [];
}

function namedKeys(file: string): string[] {
  const source = fs.readFileSync(path.join(ROOT, file), "utf-8");
  const found: string[] = [];
  const add = (family: string, keys: string[]) =>
    found.push(...keys.map((k) => `${family}.${k}`));
  // Refusal.ts builds nothing but refusals.
  const whole = file.endsWith("/Refusal.ts") ? "refusal" : null;

  const visit = (node: Node, returns: string | null) => {
    let family = returns;
    if (node.type === "FunctionDeclaration") {
      family = RETURNS[node.id?.name ?? ""] ?? whole;
    }
    if (node.type === "ReturnStatement" && node.argument && family !== null) {
      for (const o of objects(node.argument)) add(family, lineKeys(o));
    }
    if (node.type === "Property" && node.key.type === "Identifier") {
      const under = PROPERTIES[node.key.name];
      if (under !== undefined) {
        for (const o of objects(node.value)) add(under, lineKeys(o));
      }
    }
    if (node.type === "CallExpression" && node.callee.type === "Identifier") {
      const [first, second] = node.arguments;
      const helper = HELPERS[node.callee.name];
      if (helper !== undefined && first && first.type !== "SpreadElement") {
        add(helper, strings(first));
      }
      if (node.callee.name === "lineText" && isStringLiteral(first)) {
        for (const o of objects(second)) add(first.value, lineKeys(o));
      }
    }
    forEachChild(node, (child) => visit(child, family));
  };
  visit(parseSource(file, source), whole);
  return found;
}

const FILES = [
  "src/client/hud/Strikes.ts",
  "src/client/hud/Refusal.ts",
  "src/client/hud/MapOrders.ts",
  "src/client/hud/Influence.ts",
  "src/client/hud/layers/OperationsBoard.ts",
];

describe.each(["en", "fr"])("the lines of the orders in %s.json", (lang) => {
  const texts = JSON.parse(
    fs.readFileSync(path.join(ROOT, `resources/lang/${lang}.json`), "utf-8"),
  );
  const has = (key: string) =>
    typeof key.split(".").reduce((at, part) => at?.[part], texts) === "string";

  test.each(FILES)("%s names no missing text", (file) => {
    const keys = namedKeys(file);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !has(key))).toEqual([]);
  });
});

test("the reading of the source sees each way to name a line", () => {
  const seen = new Set(FILES.flatMap(namedKeys));
  for (const key of [
    "strikes.status.under_way",
    "strikes.status.two_missiles",
    "strikes.status.threat",
    "strikes.aim.no_building",
    "strikes.aim.ice_salvo",
    "strikes.aim.airlift_free",
    "refusal.salvo_far",
    "refusal.bombers_far",
    "refusal.needs_carrier",
  ]) {
    expect(seen).toContain(key);
  }
});
