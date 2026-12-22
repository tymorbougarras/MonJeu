import type { PageArt } from "./PageBlocks";
import { PAGE } from "./PageFormat";
import { atlas } from "./PageNew";
import { crise } from "./PageNight";
import { dossier } from "./PageOld";
import { PageSheet } from "./PageSheet";
import type { FrontPage } from "./PageText";

/**
 * The front page printed in the three art directions: an old newspaper
 * (dossier), a paper of today (atlas), the bulletin of a war room (crise).
 * One canvas, that is shown and that is saved.
 */

export type PageStyle = "dossier" | "atlas" | "crise";

/** The fonts of each, to be there before anything is written. */
export const PAGE_FONTS: Record<PageStyle, readonly string[]> = {
  dossier: [
    '900 40px "Fraunces"',
    '400 40px "Fraunces"',
    '400 40px "Courier Prime"',
    '700 40px "Courier Prime"',
    '400 40px "Special Elite"',
  ],
  atlas: ['900 40px "Inter"', '400 40px "Inter"'],
  crise: ['700 40px "Space Grotesk"', '400 40px "JetBrains Mono"'],
};

export function printPage(
  canvas: HTMLCanvasElement,
  style: PageStyle,
  page: FrontPage,
  art: PageArt,
): void {
  canvas.width = PAGE.w;
  canvas.height = PAGE.h;
  const sheet = new PageSheet(canvas);
  const print = { dossier, atlas, crise }[style];
  print(sheet, page, art);
}
