import {
  grains,
  lay,
  type PageArt,
  pictureHeight,
  plan,
  ring,
  SHOT,
  strip,
  type Type,
} from "./PageBlocks";
import { engrave } from "./PageEngraving";
import { PAGE } from "./PageFormat";
import { columns, type Font, type PageSheet, tallest } from "./PageSheet";
import type { FrontPage } from "./PageText";

/** The old newspaper: brown paper, black and red ink, an engraving. */

const OLD = {
  paper: "#eadbb5",
  ink: "#2a1c0e",
  sub: "#6a5232",
  red: "#7a1c2c",
  line: "rgb(42 28 14 / 0.45)",
};
const FRAUNCES = '"Fraunces", Georgia, serif';
const COURIER = '"Courier Prime", "Courier New", monospace';
const ELITE = '"Special Elite", "Courier Prime", monospace';

export function dossier(sheet: PageSheet, page: FrontPage, art: PageArt): void {
  const { pen } = sheet;
  const [M, W, H] = [72, PAGE.w, PAGE.h];
  const mid = W / 2;
  const wide = W - 2 * M;
  oldPaper(sheet);
  const small: Font = { family: COURIER, weight: 700, spacing: 0.02 };
  const ink = { color: OLD.ink };

  sheet.text(page.number, M, 74, small, 27, ink);
  sheet.text(
    page.special,
    mid,
    74,
    { ...small, capitals: true, spacing: 0.14 },
    25,
    {
      color: OLD.red,
      align: "center",
    },
  );
  sheet.text(page.site, W - M, 74, small, 27, { ...ink, align: "right" });
  sheet.rule(M, 92, wide, 2, OLD.ink);

  const name: Font = { family: FRAUNCES, weight: 900, spacing: -0.03 };
  const top = sheet.fit(page.name, name, wide, { from: 150, to: 80, lines: 1 });
  sheet.text(top.lines[0], mid, 92 + 26 + top.px * 0.82, name, top.px, {
    ...ink,
    align: "center",
  });
  let y = 92 + 26 + top.px * 0.82 + 44;
  sheet.rule(M, y, wide, 7, OLD.ink);
  sheet.rule(M, y + 11, wide, 2, OLD.ink);
  y += 13;
  const day: Font = { family: COURIER, weight: 400 };
  sheet.text(cap(page.date), M, y + 36, day, 28, ink);
  sheet.text("SovNation", mid, y + 36, { ...day, weight: 700 }, 28, {
    ...ink,
    align: "center",
  });
  sheet.text(page.length, W - M, y + 36, day, 28, { ...ink, align: "right" });
  y += 52;
  sheet.rule(M, y, wide, 2, OLD.ink);

  const great: Font = { family: FRAUNCES, weight: 900, spacing: -0.025 };
  const head = sheet.fit(page.headline, great, wide, {
    from: 136,
    to: 74,
    lines: page.headline.length > 26 ? 2 : 1,
  });
  y += 14;
  for (const line of head.lines) {
    y += head.px * 0.95;
    sheet.text(line, mid, y, great, head.px, { ...ink, align: "center" });
  }
  y += head.px * 0.26;
  if (page.deck !== "") {
    const say: Font = { family: FRAUNCES, weight: 400 };
    const deck = sheet.fit(page.deck, say, wide - 60, {
      from: 37,
      to: 28,
      lines: 2,
    });
    for (const line of deck.lines) {
      y += deck.px * 1.26;
      sheet.text(line, mid, y, say, deck.px, {
        color: OLD.sub,
        align: "center",
      });
    }
  }
  y = Math.round(y + 34);

  const t: Type = {
    title: { family: FRAUNCES, weight: 800, spacing: -0.015 },
    body: { family: FRAUNCES, weight: 400 },
    label: small,
    figure: { family: FRAUNCES, weight: 700 },
    ink: OLD.ink,
    sub: OLD.sub,
    accent: OLD.red,
    big: 1.28,
    leading: 1.32,
    labels: false,
  };
  const type = { from: 31, to: 21, gutter: 56, gap: 1.5 };
  const track = "rgb(42 28 14 / 0.12)";
  const { sets, hasStrip } = plan(sheet, page, art, t, track, wide, type);
  const [caption, figures, foot] = [38 + 26 + 34, hasStrip ? 138 : 0, 62];
  const high = pictureHeight(
    H - y - caption - figures - foot - tallest(sets, wide, type),
    { least: 460, most: 780 },
  );
  const shot = art.shoot((wide - 12) / SHOT, (high - 12) / SHOT);
  engrave(shot, art.me, OLD);
  sheet.rule(M, y, wide, high, OLD.ink);
  sheet.rule(M + 3, y + 3, wide - 6, high - 6, OLD.paper);
  lay(sheet, shot, M + 6, y + 6);
  ring(sheet, shot, M + 6, y + 6, OLD.ink, OLD.paper);
  y += high + 38;
  const typed: Font = { family: ELITE, weight: 400 };
  const under = sheet.fit(
    [page.caption.title, page.caption.line].filter((s) => s !== "").join(" — "),
    typed,
    wide,
    { from: 29, to: 21, lines: 1 },
  );
  sheet.text(under.lines[0], mid, y, typed, under.px, {
    color: OLD.sub,
    align: "center",
  });
  y += 26;
  sheet.rule(M, y, wide, 2, OLD.ink);
  sheet.rule(M, y + 6, wide, 2, OLD.ink);
  if (hasStrip) {
    strip(sheet, page, M, y + 8, wide, {
      high: figures - 10,
      gap: 24,
      pad: 4,
      between: OLD.line,
      value: { family: FRAUNCES, weight: 900, spacing: -0.02 },
      valueColor: OLD.red,
      label: { family: FRAUNCES, weight: 400 },
      labelColor: OLD.ink,
      big: 54,
      small: 25,
      center: true,
    });
    y += figures;
    sheet.rule(M, y, wide, 2, OLD.ink);
  }
  y += 34;
  const box = { x: M, y, w: wide, h: H - foot - y };
  columns(sets, box, {
    ...type,
    between: (x, at, w) => sheet.rule(x + w * 0.3, at, w * 0.4, 2, OLD.line),
  });
  const w =
    (box.w - type.gutter * (sets.length - 1)) / Math.max(1, sets.length);
  for (let i = 1; i < sets.length; i++) {
    const x = M + i * (w + type.gutter) - type.gutter / 2 - 1;
    sheet.rule(x, y, 2, box.h, OLD.line);
  }
  wear(pen);
}

const cap = (text: string) =>
  text.slice(0, 1).toLocaleUpperCase() + text.slice(1);

/** Paper that has been folded, handled, and left in a drawer. */
function oldPaper(sheet: PageSheet): void {
  const { pen } = sheet;
  const { w, h } = PAGE;
  sheet.rule(0, 0, w, h, OLD.paper);
  const edge = pen.createRadialGradient(
    w / 2,
    h / 2,
    h * 0.3,
    w / 2,
    h / 2,
    h * 0.72,
  );
  edge.addColorStop(0, "rgb(150 104 40 / 0)");
  edge.addColorStop(1, "rgb(150 104 40 / 0.34)");
  pen.fillStyle = edge;
  pen.fillRect(0, 0, w, h);
  const grain = document.createElement("canvas");
  grain.width = w / 4;
  grain.height = h / 4;
  const g = grain.getContext("2d")!;
  const image = g.createImageData(grain.width, grain.height);
  const next = grains(7);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = next.next().value;
    image.data[i] = 90;
    image.data[i + 1] = 58;
    image.data[i + 2] = 18;
    image.data[i + 3] = v > 0.985 ? 46 : v * 16;
  }
  g.putImageData(image, 0, 0);
  pen.imageSmoothingEnabled = false;
  pen.drawImage(grain, 0, 0, w, h);
}

/** The two folds of a paper sold in the street. */
function wear(pen: CanvasRenderingContext2D): void {
  const { w, h } = PAGE;
  const fold = (x: number, y: number, fw: number, fh: number) => {
    const isFlat = fw > fh;
    const g = isFlat
      ? pen.createLinearGradient(0, y - 14, 0, y + 14)
      : pen.createLinearGradient(x - 14, 0, x + 14, 0);
    g.addColorStop(0, "rgb(80 50 16 / 0)");
    g.addColorStop(0.48, "rgb(80 50 16 / 0.16)");
    g.addColorStop(0.5, "rgb(255 248 226 / 0.34)");
    g.addColorStop(0.56, "rgb(255 248 226 / 0.1)");
    g.addColorStop(1, "rgb(255 248 226 / 0)");
    pen.fillStyle = g;
    if (isFlat) pen.fillRect(0, y - 14, w, 28);
    else pen.fillRect(x - 14, 0, 28, h);
  };
  fold(0, h / 2, w, 1);
}
