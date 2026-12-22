/**
 * The engine only knows the country names of the map files ("Spain"). A
 * message that names a country must say which one it is (focusPlayerID), or
 * the client can't put the viewer's own name for it instead ("Espagne", or an
 * anonymous one): see EventsDisplay.resolveParams.
 */
import fs from "fs";
import { type Node } from "oxc-parser";
import path from "path";
import { fileURLToPath } from "url";
import { expect, test } from "vitest";
import { forEachChild, parseSource } from "./util/sourceAst";

const ENGINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../packages/engine/src",
);
const PARAMS = 4;
const FOCUS_PLAYER = 6;

function isMissing(arg: Node | undefined): boolean {
  return (
    arg === undefined || (arg.type === "Identifier" && arg.name === "undefined")
  );
}

function namesSomeone(arg: Node | undefined): boolean {
  return (
    arg?.type === "ObjectExpression" &&
    arg.properties.some(
      (p) =>
        p.type === "Property" &&
        p.key.type === "Identifier" &&
        p.key.name === "name",
    )
  );
}

test("a message that names a country says which one", () => {
  let named = 0;
  const nameless: string[] = [];
  const files = fs
    .readdirSync(ENGINE, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"));
  for (const file of files) {
    const text = fs.readFileSync(path.join(ENGINE, file), "utf8");
    if (!text.includes("displayMessage(")) continue;
    const visit = (node: Node): void => {
      if (
        node.type === "CallExpression" &&
        node.callee.type === "MemberExpression" &&
        node.callee.property.type === "Identifier" &&
        node.callee.property.name === "displayMessage" &&
        namesSomeone(node.arguments[PARAMS])
      ) {
        named++;
        if (isMissing(node.arguments[FOCUS_PLAYER])) {
          const line = text.slice(0, node.start).split("\n").length;
          nameless.push(`${file}:${line}`);
        }
      }
      forEachChild(node, visit);
    };
    visit(parseSource(file, text));
  }
  expect(named).toBeGreaterThan(10);
  expect(nameless).toEqual([]);
});
