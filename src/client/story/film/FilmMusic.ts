import { assetUrl } from "@sovnation/shared/AssetUrls";
import { Howler } from "howler";
import { audioMixer } from "../../sound/AudioMixer";
import { FILM_TRACK } from "../../sound/Sounds";

/** Its level for a player who had the game's music off and asks for it. */
const ASKED = 0.4;

/**
 * The film's own music, and its clock: the picture follows what is heard. A
 * page that may not play it, or a player who wants none, has the film run on
 * the page's clock.
 */
export class FilmMusic {
  private readonly player = new Audio();
  private isOn: boolean;
  private from = 0;
  private since: number | null = null;
  private readonly forget: () => void;

  constructor() {
    this.isOn = audioMixer()?.isAudible("music") ?? false;
    this.player.preload = "auto";
    this.player.src = assetUrl(FILM_TRACK);
    this.forget = audioMixer()?.onChange(() => this.level()) ?? (() => {});
    this.level();
  }

  get on(): boolean {
    return this.isOn;
  }

  set on(on: boolean) {
    this.isOn = on;
    this.level();
  }

  private level(): void {
    const mixer = audioMixer();
    // Asked for here by somebody who hears none in the game: it is heard.
    const isHeard = mixer?.isAudible("music") === true;
    this.player.volume = Math.min(
      1,
      isHeard ? mixer.volumeFor("music") * Howler.volume() : ASKED,
    );
    this.player.muted = !this.isOn;
  }

  play(second: number): void {
    this.from = second;
    this.since = performance.now();
    this.player.currentTime = second;
    // Refused in a page nobody has touched yet: the film goes on without it.
    void this.player.play().catch(() => {});
  }

  stop(): void {
    this.from = this.now();
    this.since = null;
    this.player.pause();
  }

  /** The second of the film it is at. */
  now(): number {
    if (this.since === null) return this.from;
    const page = this.from + (performance.now() - this.since) / 1000;
    const { player } = this;
    if (player.paused || player.ended || player.readyState < 3) return page;
    // Its own clock goes by steps: followed only when they part.
    const heard = player.currentTime;
    if (Math.abs(heard - page) > 0.12) {
      this.from = heard;
      this.since = performance.now();
      return heard;
    }
    return page;
  }

  dispose(): void {
    this.forget();
    this.player.pause();
    this.player.removeAttribute("src");
    this.player.load();
  }
}
