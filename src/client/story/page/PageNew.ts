import {
  lay,
  type PageArt,
  pictureHeight,
  plan,
  ring,
  SHOT,
  strip,
  type Type,
} from "./PageBlocks";
import { PAGE } from "./PageFormat";
import { columns, type Font, type PageSheet, tallest } from "./PageSheet";
import type { FrontPage } from "./PageText";

/** The paper of today: white, one blue, the map in full colour. */

const NEW = {
  paper: "#ffffff",
  ink: "#0b1120",
  sub: "#5b6474",
  blue: "#0a6fe0",
};
const INTER = '"Inter", system-ui, sans-serif';

export function atlas(sheet: PageSheet, page: FrontPage, art: PageArt): void {
  const [M, W, H] = [72, PAGE.w, PAGE.h];
  const wide = W - 2 * M;
  sheet.rule(0, 0, W, H, NEW.paper);
  sheet.rule(0, 0, W, 14, NEW.blue);
  const name: Font = { family: INTER, weight: 900, spacing: -0.05 };
  const day: Font = { family: INTER, weight: 500, spacing: -0.01 };
  const top = sheet.fit(page.name, name, wide * 0.66, {
    from: 70,
    to: 44,
    lines: 1,
  });
  sheet.text(top.lines[0], M, 106, name, top.px, { color: NEW.ink });
  sheet.text(`${page.number} · ${page.date}`, W - M, 78, day, 26, {
    color: NEW.sub,
    align: "right",
  });
  sheet.text(page.length, W - M, 110, day, 26, {
    color: NEW.sub,
    align: "right",
  });

  const at = 146;
  const great: Font = { family: INTER, weight: 900, spacing: -0.052 };
  const head = sheet.fit(page.headline, great, wide, {
    from: 138,
    to: 80,
    lines: page.headline.length > 22 ? 2 : 1,
  });
  const say: Font = { family: INTER, weight: 500, spacing: -0.02 };
  const deck = sheet.fit(page.deck, say, wide, { from: 37, to: 28, lines: 2 });
  const lead =
    8 +
    head.lines.length * head.px * 0.98 +
    head.px * 0.24 +
    deck.lines.length * deck.px * 1.3 +
    44;

  const t: Type = {
    title: { family: INTER, weight: 800, spacing: -0.035 },
    body: { family: INTER, weight: 400, spacing: -0.012 },
    label: { family: INTER, weight: 700, spacing: 0 },
    figure: { family: INTER, weight: 800, spacing: -0.03 },
    ink: NEW.ink,
    sub: NEW.sub,
    accent: NEW.blue,
    big: 1.25,
    leading: 1.38,
    labels: true,
  };
  const type = { from: 30, to: 20, gutter: 60, gap: 1.5 };
  const { sets, hasStrip } = plan(sheet, page, art, t, "#e9edf3", wide, type);
  const [figures, foot] = [hasStrip ? 146 : 0, 112];
  const high = pictureHeight(
    H - at - lead - figures - 34 - foot - tallest(sets, wide, type),
    { least: 540, most: 860 },
  );
  const shot = art.shoot(W / SHOT, high / SHOT);
  lay(sheet, shot, 0, at);
  ring(sheet, shot, 0, at, "#ffffff", NEW.ink);
  const tag: Font = { family: INTER, weight: 600, spacing: -0.01 };
  const said = [page.caption.title, page.caption.line]
    .filter((s) => s !== "")
    .join(". ");
  const under = sheet.fit(said, tag, W - M - 60, {
    from: 25,
    to: 18,
    lines: 1,
  });
  const tw = sheet.width(under.lines[0], tag, under.px);
  sheet.rule(0, at + high - 52, M + tw + 28, 52, NEW.paper);
  sheet.text(under.lines[0], M, at + high - 14, tag, under.px, {
    color: NEW.sub,
  });

  let y = at + high + 8;
  for (const line of head.lines) {
    y += head.px * 0.98;
    sheet.text(line, M - head.px * 0.04, y, great, head.px, { color: NEW.ink });
  }
  y += head.px * 0.24;
  for (const line of deck.lines) {
    y += deck.px * 1.3;
    sheet.text(line, M, y, say, deck.px, { color: NEW.sub });
  }
  y = Math.round(at + high + lead);
  sheet.rule(M, y, wide, 3, NEW.ink);
  if (hasStrip) {
    strip(sheet, page, M, y + 3, wide, {
      high: figures - 3,
      gap: 28,
      pad: 0,
      value: { family: INTER, weight: 900, spacing: -0.045 },
      valueColor: NEW.blue,
      label: { family: INTER, weight: 500, spacing: -0.01 },
      labelColor: NEW.sub,
      big: 60,
      small: 25,
    });
    y += figures;
    sheet.rule(M, y, wide, 1, "#d5dbe5");
  }
  y += 34;
  columns(sets, { x: M, y, w: wide, h: H - foot - y }, type);
  sheet.rule(M, H - 74, wide, 1, "#d5dbe5");
  sheet.text("SovNation", M, H - 32, { ...tag, weight: 800 }, 26, {
    color: NEW.ink,
  });
  sheet.text(page.site, W - M, H - 32, tag, 26, {
    color: NEW.blue,
    align: "right",
  });
}
