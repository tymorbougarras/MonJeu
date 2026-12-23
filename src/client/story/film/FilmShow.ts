import { assetUrl } from "@sovnation/shared/AssetUrls";
import { endScreenStats } from "../../hud/EndScreenStats";
import type { MapRenderer } from "../../render/gl/MapRenderer";
import { flagPixels } from "../../sovnation/Finale";
import { localNationName } from "../../sovnation/NationNames";
import { renderPercent, translateText } from "../../Utils";
import type { GameView } from "../../view/GameView";
import { MERCENARY_GREY, MERCENARY_IRON } from "../../view/GreyArmy";
import type { Chronicle, Country } from "../Chronicle";
import type { Chronicler } from "../Chronicler";
import { storyLang } from "../Words";
import { type Rgb } from "./FilmLand";
import { PageLetters } from "./FilmLetters";
import {
  type Actor,
  FilmPainter,
  type FilmWords,
  type Taken,
} from "./FilmPainter";
import { type FilmScript, type Star, writeScript } from "./FilmScript";
import { FILM, PICTURE } from "./FilmTimes";
import { filmWords, ranked } from "./FilmWords";

/**
 * The film of the game that is being played: gathers what it needs, a piece at
 * a time so that the page never stops, then paints any second of it on its
 * canvas. Each pixel of the film is four of the video's; its last picture is
 * the map itself, as fine as the video.
 */

const { w, h, map, scale } = PICTURE;

/** Seconds after a great moment its photograph is taken. */
const PHOTO = { bomb: 1.05, battle: 0.6 } as const;

export interface Photograph extends Taken {
  canvas: HTMLCanvasElement;
}

export type FilmView = Pick<MapRenderer, "wholeMap">;

const tone = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const pause = () => new Promise((next) => setTimeout(next, 0));

/** The countries as they are called and coloured in this game. */
export function whoIsWho(game: GameView, chronicle: Chronicle) {
  const names = new Map<number, string>();
  for (const c of chronicle.countries) names.set(c.id, localNationName(c.name));
  for (const p of game.playerViews()) names.set(p.smallID(), p.displayName());
  for (const p of game.armyViews()) {
    if (!p.isMercenary()) continue;
    names.set(p.smallID(), translateText("film.mercenaries"));
  }
  return (id: number) => names.get(id) ?? "?";
}

/** Its flag in the game, or the one the chronicle knew. */
export function flagOf(game: GameView, country: Country): string | null {
  const player = game
    .playerViews()
    .find((p) => p.smallID() === country.id && p.cosmetics.flag !== undefined);
  if (player?.cosmetics.flag) return assetUrl(player.cosmetics.flag);
  return country.flag === null ? null : assetUrl(`flags/${country.flag}.svg`);
}

/** Who won, as far as the chronicle knows; 0 for nobody. */
export function winnerOf(chronicle: Chronicle): number {
  return chronicle.moments.find((m) => m.k === "win")?.who ?? 0;
}

/** Seconds of play at a tick of the game. */
export function secondsAt(game: GameView): (tick: number) => number {
  const start = game.ticks() - game.ticksSinceStart();
  return (tick) => Math.max(0, (tick - start) / 10);
}

export class FilmShow {
  readonly canvas = document.createElement("canvas");
  private readonly pen: CanvasRenderingContext2D;
  private readonly small = document.createElement("canvas");
  private readonly smallPen: CanvasRenderingContext2D;

  private constructor(
    /** What it tells and in which words. */
    readonly chronicle: Chronicle,
    readonly script: FilmScript,
    readonly words: FilmWords,
    private readonly painter: FilmPainter,
    private readonly sheet: ImageData,
    /** The map as it stands, twice as fine as the sheet. */
    readonly world: HTMLCanvasElement,
    /** Minutes the game lasted. */
    readonly minutes: number,
  ) {
    this.canvas.width = w * scale;
    this.canvas.height = h * scale;
    this.small.width = w;
    this.small.height = h;
    this.pen = this.canvas.getContext("2d", { alpha: false })!;
    this.smallPen = this.small.getContext("2d")!;
  }

  /** Null when the map can't be painted. */
  static async of(
    game: GameView,
    chronicler: Chronicler,
    view: FilmView,
    still: boolean,
  ): Promise<FilmShow | null> {
    const live = chronicler.finished();
    // The game may go on while the film is watched.
    const chronicle: Chronicle = {
      ...live,
      moments: [...live.moments],
      countries: [...live.countries],
    };
    const steps = [...live.land.steps];
    const me = game.myPlayer()?.smallID() ?? 0;
    const winner = winnerOf(chronicle);
    const nameOf = whoIsWho(game, chronicle);
    const at = secondsAt(game);
    const lang = storyLang();
    const letters = await PageLetters.load();

    const pictures: ImageData[] = [];
    for (const [wide, what] of [
      [w, "ground"],
      [w * scale, "ground"],
      [w * scale, "countries"],
    ] as const) {
      const picture = view.wholeMap(wide, wide / 2, what);
      if (picture === null) return null;
      pictures.push(picture);
      await pause();
    }
    const [ground, groundNear, last] = pictures;
    const world = document.createElement("canvas");
    world.width = last.width;
    world.height = last.height;
    world.getContext("2d")!.putImageData(last, 0, 0);

    const actors = new Map<number, Actor>();
    for (const c of chronicle.countries) {
      const isSeen = c.id === me || c.id === winner;
      actors.set(c.id, {
        name: nameOf(c.id),
        fill: tone(c.fill),
        edge: tone(c.edge),
        flag: isSeen ? await flagPixels(flagOf(game, c)) : null,
      });
    }
    // Their land is no country's, but somebody is on it.
    for (const p of game.armyViews()) {
      if (!p.isMercenary()) continue;
      actors.set(p.smallID(), {
        name: nameOf(p.smallID()),
        fill: tone(MERCENARY_GREY.toHex()),
        edge: tone(MERCENARY_IRON.toHex()),
        flag: null,
      });
    }
    const script = writeScript(chronicle, {
      me,
      mapW: game.width(),
      mapH: game.height(),
      land: game.numLandTiles(),
      still,
    });
    await pause();
    const stats = endScreenStats(game);
    const isAlive = game.myPlayer()?.isAlive() === true;
    const fell = chronicle.moments.find((m) => m.k === "fall" && m.who === me);
    const words = filmWords({
      chronicle,
      script,
      lang,
      nameOf,
      placeOf: (m) => chronicler.place(m),
      secondsAt: at,
      me,
      winner,
      result:
        isAlive && stats !== null && stats.rank !== null
          ? {
              rank: ranked(stats.rank, lang),
              land: renderPercent((stats.landShare ?? 0) * 100, 0),
            }
          : null,
      fellAt: fell?.t ?? null,
    });
    const sheet = new ImageData(w, h);
    const cells =
      (game.numLandTiles() * w * (w / 2)) / (game.width() * game.height());
    const painter = new FilmPainter(
      sheet,
      {
        script,
        words,
        actors,
        me,
        winner,
        land: cells,
        steps,
        ground,
        groundNear,
      },
      letters,
    );
    for (let from = performance.now(); painter.prepare();) {
      if (performance.now() - from < 10) continue;
      await pause();
      from = performance.now();
    }
    const minutes = Math.max(1, Math.round(at(chronicle.until) / 60));
    return new FilmShow(
      chronicle,
      script,
      words,
      painter,
      sheet,
      world,
      minutes,
    );
  }

  /** A great moment seen from close when its fire is at its highest, as many
   *  of the film's own pixels as the frame takes. */
  photograph(
    { at, moment, x, y }: Star,
    wide: number,
    high: number,
    clear: number,
  ): Photograph {
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(w, wide);
    canvas.height = Math.min(map, high);
    const late = moment.k === "bomb" ? PHOTO.bomb : PHOTO.battle;
    const second = Math.min(FILM.chord - 0.1, at + late);
    const taken = this.painter.photograph(
      second,
      { x, y },
      canvas.width,
      canvas.height,
      clear,
    );
    canvas.getContext("2d")!.putImageData(this.sheet, -taken.x, -taken.y);
    return { ...taken, canvas };
  }

  /** Paints this second of it. */
  readonly draw = (second: number): void => {
    this.painter.paint(second);
    this.smallPen.putImageData(this.sheet, 0, 0);
    const { pen, canvas } = this;
    pen.imageSmoothingEnabled = false;
    if (second >= FILM.chord) {
      const high = map * scale;
      pen.drawImage(
        this.world,
        0,
        0,
        canvas.width,
        high,
        0,
        0,
        canvas.width,
        high,
      );
    }
    pen.drawImage(this.small, 0, 0, canvas.width, canvas.height);
  };
}
