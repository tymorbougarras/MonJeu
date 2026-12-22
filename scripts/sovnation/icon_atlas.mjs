// Renders the structure icon atlas the map draws (StructurePass): one 64px
// white mask per structure, in STRUCTURE_ORDER, from images/sov.
// Run: node scripts/sovnation/icon_atlas.mjs
import fs from "fs";
import { createRequire } from "module";
import path from "path";

// Playwright is not one of the game's packages: NODE_PATH says where it is.
const { chromium } = createRequire(import.meta.url)("playwright");

const ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  "../..",
);
// Keep in step with STRUCTURE_ORDER in src/client/render/gl/passes/StructureTokens.ts.
const ORDER = [
  "city",
  "port",
  "factory",
  "defense-post",
  "sam-launcher",
  "missile-silo",
  "airport",
  "farm",
  "coastal-battery",
  "oil-well",
  "gas-field",
  "gold-mine",
  "grain-fields",
  "plantation",
  "fishery",
  "rare-earth-mine",
  "lumber-camp",
  "uranium-mine",
];
const CELL = 64;
const PAD = 10;
const urls = ORDER.map(
  (n) =>
    "data:image/svg+xml;base64," +
    fs
      .readFileSync(path.join(ROOT, "resources/images/sov", `${n}.svg`))
      .toString("base64"),
);
const browser = await chromium.launch();
const page = await browser.newPage();
const dataUrl = await page.evaluate(
  async ([urls, cell, pad]) => {
    const c = document.createElement("canvas");
    c.width = cell * urls.length;
    c.height = cell;
    const ctx = c.getContext("2d");
    for (let i = 0; i < urls.length; i++) {
      const img = new Image();
      img.src = urls[i];
      await img.decode();
      ctx.drawImage(img, i * cell + pad, pad, cell - 2 * pad, cell - 2 * pad);
    }
    return c.toDataURL("image/png");
  },
  [urls, CELL, PAD],
);
await browser.close();
fs.writeFileSync(
  path.join(ROOT, "resources/atlases/icon-atlas.png"),
  Buffer.from(dataUrl.split(",")[1], "base64"),
);
console.log("wrote icon atlas,", ORDER.length, "cells");
