import { endScreenStats } from "../../hud/EndScreenStats";
import { currentDa } from "../../sovnation/Da";
import { flagPixels } from "../../sovnation/Finale";
import type { FlagPixels } from "../../sovnation/FinalePainter";
import type { GameView } from "../../view/GameView";
import type { Chronicler } from "../Chronicler";
import { peaks, type Star } from "../film/FilmScript";
import {
  FilmShow,
  type FilmView,
  flagOf,
  secondsAt,
  whoIsWho,
  winnerOf,
} from "../film/FilmShow";
import { LAND_COLS, LAND_ROWS } from "../LandLog";
import { storyLang } from "../Words";
import type { Shot } from "./PageBlocks";
import { PAGE_FONTS, printPage } from "./PagePress";
import { type FrontPage, frontPage } from "./PageText";

/** The front page of the game that is being played: gathered, then printed on
 *  a canvas in the page's art direction. */
export interface PageShow {
  canvas: HTMLCanvasElement;
  page: FrontPage;
  minutes: number;
}

/** Null when the map can't be painted. */
export async function pageOf(
  game: GameView,
  chronicler: Chronicler,
  view: FilmView,
): Promise<PageShow | null> {
  const film = await FilmShow.of(game, chronicler, view, false);
  if (film === null) return null;
  const { chronicle, script, words, minutes } = film;
  const land = game.numLandTiles() - game.numTilesWithFallout();
  const alive = game
    .playerViews()
    .filter((p) => p.isAlive() && p.numTilesOwned() > 0)
    .sort((a, b) => b.numTilesOwned() - a.numTilesOwned());
  const stats = endScreenStats(game);
  const me = game.myPlayer();
  const cells =
    (game.numLandTiles() * LAND_COLS * LAND_ROWS) /
    (game.width() * game.height());
  const page = frontPage({
    chronicle,
    script,
    words,
    lang: storyLang(),
    nameOf: whoIsWho(game, chronicle),
    placeOf: (m) => chronicler.place(m),
    secondsAt: secondsAt(game),
    me: me?.smallID() ?? 0,
    winner: winnerOf(chronicle),
    ticks: game.ticks(),
    result:
      me?.isAlive() === true && stats?.rank
        ? { rank: stats.rank, share: stats.landShare ?? 0 }
        : null,
    world: alive.map((p) => ({
      id: p.smallID(),
      share: land > 0 ? p.numTilesOwned() / land : 0,
    })),
    peaks: peaks(chronicle, cells),
  });

  const style = currentDa();
  const [flags] = await Promise.all([
    flagsOf(game, chronicler, page),
    Promise.all(
      PAGE_FONTS[style].map((f) => document.fonts.load(f, "Éa")),
    ).catch((e: unknown) => console.warn("front page: a font is missing", e)),
  ]);
  const { star } = page;
  // A player who has fallen sees where their country was.
  const lost = me?.isAlive() === true ? null : script.home;
  const canvas = document.createElement("canvas");
  printPage(canvas, style, page, {
    shoot: (w, h, clear = 1) =>
      star === null
        ? asItStands(game, view, w, h, lost)
        : greatMoment(game, film, star, w, h, clear),
    flags,
    colors: new Map(chronicle.countries.map((c) => [c.id, c.fill])),
    me: me?.smallID() ?? 0,
  });
  return { canvas, page, minutes };
}

/** Which of a picture's pixels are the sea; `at` gives their place, 0..1 of
 *  the map. */
function seaOf(
  game: GameView,
  w: number,
  h: number,
  at: (x: number, y: number) => [number, number],
): { sea: Uint8Array; tile: (x: number, y: number) => number } {
  const inside = (part: number, all: number) =>
    Math.max(0, Math.min(all - 1, Math.floor(part * all)));
  const tile = (x: number, y: number) => {
    const [px, py] = at(x, y);
    return game.ref(inside(px, game.width()), inside(py, game.height()));
  };
  const sea = new Uint8Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) sea[i] = game.isWater(tile(x, y)) ? 1 : 0;
  }
  return { sea, tile };
}

function greatMoment(
  game: GameView,
  film: FilmShow,
  star: Star,
  w: number,
  h: number,
  clear: number,
): Shot {
  const shot = film.photograph(star, w, h, clear);
  const { canvas, cellAt, mark } = shot;
  const { sea } = seaOf(game, canvas.width, canvas.height, (x, y) => {
    const cell = cellAt(x, y);
    return [cell.x / LAND_COLS, cell.y / LAND_ROWS];
  });
  // A bomb shows where it fell.
  return {
    ...shot,
    sea,
    mark: star.moment.k === "battle" ? mark : null,
    isWhole: false,
  };
}

/** The whole world as it stands, as wide as the frame. */
function asItStands(
  game: GameView,
  view: FilmView,
  w: number,
  h: number,
  home: { x: number; y: number } | null,
): Shot {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  // A frame taller than the world is wide takes a part of it.
  const wide = Math.max(w, Math.ceil(h * 2.2));
  const high = Math.round(wide / 2);
  const [left, top] = [
    Math.round((wide - w) / 2),
    Math.round((high - h) * 0.36),
  ];
  const picture = view.wholeMap(wide, high, "countries");
  if (picture === null) throw new Error("the map can't be painted");
  canvas.getContext("2d")!.putImageData(picture, -left, -top);
  const { sea, tile } = seaOf(game, w, h, (x, y) => [
    (left + x + 0.5) / wide,
    (top + y + 0.5) / high,
  ]);
  const owner = new Uint16Array(w * h);
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      owner[i] = game.ownerID(tile(x, y));
      // The map's round corners are no land.
      const isCorner =
        Math.min(x, w - 1 - x) < 8 && Math.min(y, h - 1 - y) < 18;
      if (isCorner && owner[i] === 0) sea[i] = 1;
    }
  }
  const mark =
    home === null
      ? null
      : {
          x: (home.x / LAND_COLS) * wide - left,
          y: (home.y / LAND_ROWS) * high - top,
        };
  return {
    canvas,
    sea,
    owner,
    over: new Uint8Array(w * h),
    mark,
    isWhole: true,
  };
}

async function flagsOf(
  game: GameView,
  chronicler: Chronicler,
  { world }: FrontPage,
): Promise<Map<number, FlagPixels>> {
  const flags = new Map<number, FlagPixels>();
  await Promise.all(
    world.map(async ({ id }) => {
      const country = chronicler.chronicle.countries.find((c) => c.id === id);
      if (country === undefined) return;
      const pixels = await flagPixels(flagOf(game, country));
      if (pixels !== null) flags.set(id, pixels);
    }),
  );
  return flags;
}
