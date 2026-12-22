import {
  lay,
  type PageArt,
  pictureHeight,
  plan,
  type Shot,
  SHOT,
  strip,
  type Type,
} from "./PageBlocks";
import { PAGE } from "./PageFormat";
import { columns, type Font, type PageSheet, tallest } from "./PageSheet";
import type { FrontPage } from "./PageText";

/** The bulletin of a war room: night, amber, a sight on the map. */

const NIGHT = {
  back: "#0a0e16",
  panel: "#111723",
  ink: "#e9eef6",
  sub: "#8e9db2",
  amber: "#ffb547",
  line: "rgb(170 210 255 / 0.18)",
};
const GROTESK = '"Space Grotesk", system-ui, sans-serif';
const MONO = '"JetBrains Mono", ui-monospace, monospace';

export function crise(sheet: PageSheet, page: FrontPage, art: PageArt): void {
  const { pen } = sheet;
  const [M, W, H] = [64, PAGE.w, PAGE.h];
  const wide = W - 2 * M;
  sheet.rule(0, 0, W, H, NIGHT.back);
  for (let x = 0; x < W; x += 48)
    sheet.rule(x, 0, 1, H, "rgb(170 210 255 / 0.035)");
  for (let y = 0; y < H; y += 48)
    sheet.rule(0, y, W, 1, "rgb(170 210 255 / 0.035)");

  const mono: Font = { family: MONO, weight: 500 };
  const flash: Font = {
    family: MONO,
    weight: 800,
    capitals: true,
    spacing: 0.06,
  };
  const fw = sheet.width(page.special, flash, 24) + 36;
  sheet.rule(M, 44, fw, 48, NIGHT.amber);
  sheet.text(page.special, M + 18, 77, flash, 24, { color: "#1a1205" });
  sheet.text(
    `${page.number} / ${page.date} / ${page.length}`,
    W - M,
    77,
    mono,
    24,
    {
      color: NIGHT.sub,
      align: "right",
    },
  );

  const name: Font = {
    family: GROTESK,
    weight: 700,
    spacing: 0.02,
    capitals: true,
  };
  const top = sheet.fit(page.name, name, wide, { from: 50, to: 30, lines: 1 });
  sheet.text(top.lines[0], M, 148, name, top.px, { color: NIGHT.ink });
  const from = M + sheet.width(top.lines[0], name, top.px) + 28;
  sheet.rule(from, 130, W - M - from, 2, NIGHT.amber);

  const great: Font = { family: GROTESK, weight: 700, spacing: -0.04 };
  const head = sheet.fit(page.headline, great, wide, {
    from: 132,
    to: 76,
    lines: page.headline.length > 22 ? 2 : 1,
  });
  const say: Font = { family: MONO, weight: 400, spacing: -0.02 };
  const deck = sheet.fit(page.deck, say, wide, { from: 31, to: 24, lines: 2 });
  /** What the words take of the picture's foot. */
  const words =
    head.lines.length * head.px * 0.98 +
    deck.lines.length * deck.px * 1.36 +
    60;

  const t: Type = {
    title: { family: GROTESK, weight: 700, spacing: -0.02 },
    body: { family: GROTESK, weight: 400 },
    label: { family: MONO, weight: 700, capitals: true, spacing: 0.08 },
    figure: { family: MONO, weight: 700, spacing: -0.03 },
    ink: NIGHT.ink,
    sub: NIGHT.sub,
    accent: NIGHT.amber,
    big: 1.28,
    leading: 1.36,
    labels: true,
  };
  const at = 172;
  const type = { from: 30, to: 20, gutter: 56, gap: 1.6 };
  const track = "rgb(170 210 255 / 0.1)";
  const { sets, hasStrip } = plan(sheet, page, art, t, track, wide, type);
  const [figures, foot] = [hasStrip ? 136 + 40 : 0, 104];
  const high = pictureHeight(
    H - at - 34 - figures - foot - tallest(sets, wide, type),
    { least: 680, most: 860 },
  );
  const dusk = high - words - 130;
  const shot = art.shoot(W / SHOT, high / SHOT, (dusk + 60) / high);
  lay(sheet, shot, 0, at);
  sight(sheet, shot, 0, at);
  const night = pen.createLinearGradient(0, at + dusk, 0, at + high);
  const full = (130 + words * 0.24) / (high - dusk);
  night.addColorStop(0, "rgb(10 14 22 / 0)");
  night.addColorStop(full, "rgb(10 14 22 / 0.88)");
  night.addColorStop(1, "rgb(10 14 22 / 1)");
  pen.fillStyle = night;
  pen.fillRect(0, at + dusk, W, high - dusk);
  sheet.rule(0, at, W, 2, NIGHT.line);

  const said = [page.caption.title, page.caption.line]
    .filter((s) => s !== "")
    .join(" / ");
  let y = at + high - 6;
  for (const line of [...deck.lines].reverse()) {
    sheet.text(line, M, y, say, deck.px, { color: NIGHT.sub });
    y -= deck.px * 1.36;
  }
  y -= head.px * 0.16;
  for (const line of [...head.lines].reverse()) {
    sheet.text(line, M - head.px * 0.03, y, great, head.px, {
      color: NIGHT.amber,
    });
    y -= head.px * 0.98;
  }
  const cue = sheet.fit(said, mono, wide - 34, { from: 24, to: 17, lines: 1 });
  y -= 4;
  sheet.rule(M, y - cue.px * 0.78, 14, 14, NIGHT.amber);
  sheet.text(cue.lines[0], M + 34, y, mono, cue.px, { color: NIGHT.ink });

  y = at + high + 34;
  if (hasStrip) {
    strip(sheet, page, M, y, wide, {
      high: figures - 40,
      gap: 16,
      pad: 18,
      back: NIGHT.panel,
      top: NIGHT.amber,
      value: { family: GROTESK, weight: 700, spacing: -0.03 },
      valueColor: NIGHT.ink,
      label: { family: GROTESK, weight: 500 },
      labelColor: NIGHT.sub,
      big: 54,
      small: 24,
    });
    y += figures;
  }
  columns(
    sets,
    { x: M, y, w: wide, h: H - foot - y },
    {
      ...type,
      between: (x, at, w) => sheet.rule(x, at, w, 1, NIGHT.line),
    },
  );
  sheet.rule(M, H - 70, wide, 1, NIGHT.line);
  sheet.text("SOVNATION", M, H - 30, { ...flash, weight: 700 }, 24, {
    color: NIGHT.ink,
  });
  sheet.text(page.site, W - M, H - 30, mono, 24, {
    color: NIGHT.amber,
    align: "right",
  });
}

/** The four corners of a sight, on the place. */
function sight(sheet: PageSheet, { mark }: Shot, x: number, y: number): void {
  if (mark === null) return;
  const [cx, cy] = [x + mark.x * SHOT, y + mark.y * SHOT];
  const [half, long] = [46, 26];
  for (const [grow, color] of [
    [2, "rgb(10 14 22 / 0.7)"],
    [0, NIGHT.amber],
  ] as const) {
    for (const [dx, dy] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ]) {
      const bar = (w: number, h: number) =>
        sheet.rule(
          (dx < 0 ? cx - half : cx + half - w) - grow,
          (dy < 0 ? cy - half : cy + half - h) - grow,
          w + 2 * grow,
          h + 2 * grow,
          color,
        );
      bar(long, 6);
      bar(6, long);
    }
  }
}
