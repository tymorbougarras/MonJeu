import type { EventBus } from "@sovnation/shared/EventBus";
import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import { downloadBlob } from "../../replay/ReplayExport";
import { prefersReducedMotion } from "../../utilities/ReducedMotion";
import { renderClock, translateText } from "../../Utils";
import type { GameView } from "../../view/GameView";
import type { Chronicler } from "../Chronicler";
import { FilmPlaysEvent } from "../StoryEvents";
import { StoryStage } from "../StoryStage";
import { FilmMusic } from "./FilmMusic";
import { FilmShow, type FilmView } from "./FilmShow";
import { FILM } from "./FilmTimes";
import { type FilmFile, filmWay, type FilmWay, takeFilm } from "./FilmVideo";

/** What the film is made of. */
export interface FilmSource {
  game: GameView;
  chronicler: Chronicler;
  view: FilmView;
  eventBus: EventBus;
}

/** Seconds a press of an arrow goes. */
const STEP = 2.5;
/** What is shown of a film that waits to be started. */
const POSTER = 1.6;

/**
 * The film of the game, played: start, stop, go to any moment of it, see it
 * again, keep it as a video. For whoever asked for less motion it waits to be
 * started, and its camera doesn't move.
 */
@customElement("story-film")
export class FilmScreen extends StoryStage {
  source: FilmSource | null = null;

  @state() private show: FilmShow | null = null;
  @state() private isMissing = false;
  @state() private isPlaying = false;
  @state() private second = 0;
  @state() private isLoud = false;
  /** How this browser saves it; undefined until it is known. */
  @state() private way: FilmWay | null | undefined = undefined;
  /** 0..1 while it is being saved. */
  @state() private saving: number | null = null;
  @state() private hasFailed = false;
  @state() private file: File | null = null;

  private music: FilmMusic | null = null;
  private raf = 0;
  private taken: AbortController | null = null;
  private drawn = -1;

  protected heading(): string {
    return translateText("film.title");
  }

  connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener("visibilitychange", this.onHidden);
    void this.prepare();
  }

  disconnectedCallback(): void {
    document.removeEventListener("visibilitychange", this.onHidden);
    this.taken?.abort();
    this.pause();
    this.music?.dispose();
    this.music = null;
    super.disconnectedCallback();
  }

  private async prepare(): Promise<void> {
    const { source } = this;
    if (source === null) return;
    // The box first, then the work.
    await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
    try {
      const { game, chronicler, view } = source;
      if (!chronicler.isWorthTelling) {
        this.isMissing = true;
        return;
      }
      const still = prefersReducedMotion();
      const show = await FilmShow.of(game, chronicler, view, still);
      if (!this.isConnected) return;
      if (show === null) {
        this.isMissing = true;
        return;
      }
      this.music = new FilmMusic();
      this.isLoud = this.music.on;
      this.show = show;
      this.go(still ? POSTER : 0);
      if (!still && !document.hidden) this.play();
      this.way = await filmWay(show.canvas);
    } catch (e) {
      console.warn("no film of this game", e);
      this.isMissing = true;
    }
  }

  private onHidden = (): void => {
    if (document.hidden) this.pause();
  };

  // ------------------------------------------------------------- the clock

  private go(second: number): void {
    this.second = Math.max(0, Math.min(FILM.length, second));
    const frame = Math.floor(this.second * FILM.fps + 1e-6);
    if (frame === this.drawn) return;
    this.drawn = frame;
    this.show?.draw(frame / FILM.fps);
  }

  private play(): void {
    if (this.show === null || this.isPlaying || this.saving !== null) return;
    if (this.second >= FILM.length || this.second === POSTER) this.go(0);
    this.isPlaying = true;
    this.source?.eventBus.emit(new FilmPlaysEvent(true));
    this.music?.play(this.second);
    const frame = () => {
      if (!this.isPlaying) return;
      this.go(this.music?.now() ?? FILM.length);
      if (this.second >= FILM.length) this.pause();
      else this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private pause(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;
    cancelAnimationFrame(this.raf);
    this.music?.stop();
    this.source?.eventBus.emit(new FilmPlaysEvent(false));
  }

  private toggle(): void {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  private seek(second: number): void {
    if (this.show === null || this.saving !== null) return;
    this.go(second);
    if (this.isPlaying) this.music?.play(this.second);
  }

  protected onOwnKey(e: KeyboardEvent): boolean {
    switch (e.key) {
      case "ArrowLeft":
        this.seek(this.second - STEP);
        return true;
      case "ArrowRight":
        this.seek(this.second + STEP);
        return true;
      case "Home":
        this.seek(0);
        return true;
      case " ":
        // On a button it is that button's.
        if (document.activeElement instanceof HTMLButtonElement) return false;
        if (!e.repeat) this.toggle();
        return true;
      default:
        return false;
    }
  }

  private setLoud(on: boolean): void {
    this.isLoud = on;
    if (this.music !== null) this.music.on = on;
  }

  // ------------------------------------------------------------- the video

  private async save(): Promise<void> {
    const { show } = this;
    if (show === null || this.saving !== null) return;
    if (this.file !== null) {
      downloadBlob(this.file, this.file.name);
      return;
    }
    this.pause();
    const back = this.second;
    this.taken = new AbortController();
    const { signal } = this.taken;
    this.hasFailed = false;
    this.saving = 0;
    try {
      const file: FilmFile = await takeFilm({
        canvas: show.canvas,
        draw: show.draw,
        onProgress: (part) => {
          // One change of the page for each percent.
          const now = Math.floor(part * 100) / 100;
          if (now !== this.saving) this.saving = now;
          this.second = part * FILM.length;
        },
        signal,
      });
      this.file = new File(
        [file.blob],
        `sovnation-film-${show.minutes}min.${file.ext}`,
        { type: file.blob.type.split(";")[0] },
      );
      downloadBlob(this.file, this.file.name);
    } catch (e) {
      if (!signal.aborted) {
        console.warn("the film could not be saved", e);
        this.hasFailed = true;
      }
    } finally {
      this.saving = null;
      this.taken = null;
      this.drawn = -1;
      if (this.isConnected) this.go(back);
    }
  }

  private get canSend(): boolean {
    const { file } = this;
    return (
      file !== null &&
      typeof navigator.share === "function" &&
      navigator.canShare?.({ files: [file] }) === true
    );
  }

  private async send(): Promise<void> {
    if (this.file === null) return;
    try {
      await navigator.share({
        files: [this.file],
        title: translateText("film.title"),
      });
    } catch (e) {
      // Closed without choosing anybody.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        console.warn("the film was not sent", e);
      }
    }
  }

  // ------------------------------------------------------------- the screen

  protected content(): TemplateResult {
    const { show } = this;
    if (this.isMissing) {
      return html`<p class="story-film-wait da-note" role="status">
        ${translateText("film.none")}
      </p>`;
    }
    return html`
      <style>
        ${STYLE}
      </style>
      <div
        class="story-film-frame"
        @click=${() => this.toggle()}
        role="img"
        aria-label=${translateText("film.title")}
      >
        ${
          show === null
            ? html`<p class="story-film-wait da-note" role="status">
                ${translateText("film.making")}
              </p>`
            : show.canvas
        }
      </div>
      <div class="story-film-bar">
        ${this.renderPlay()} ${this.renderLine()} ${this.renderSound()}
        ${this.renderSave()}
      </div>
      <p class="da-note story-film-says" role="status" aria-live="polite">
        ${this.says()}
      </p>
    `;
  }

  private renderPlay() {
    const isOver = this.second >= FILM.length;
    const label = this.isPlaying
      ? translateText("film.pause")
      : isOver
        ? translateText("film.again")
        : translateText("film.play");
    return html`<button
      type="button"
      class="da-btn is-round"
      title=${label}
      aria-label=${label}
      ?disabled=${this.show === null || this.saving !== null}
      @click=${() => this.toggle()}
    >
      <of-icon
        name=${this.isPlaying ? "pause" : isOver ? "replay" : "play"}
        size="20"
      ></of-icon>
    </button>`;
  }

  private renderLine() {
    const { second } = this;
    return html`<input
        type="range"
        class="story-film-line"
        min="0"
        max=${FILM.length}
        step="any"
        .value=${String(second)}
        style="--at: ${(second / FILM.length) * 100}%"
        aria-label=${translateText("film.at")}
        aria-valuetext=${renderClock(second)}
        ?disabled=${this.show === null || this.saving !== null}
        @input=${(e: Event) =>
          this.seek(Number((e.target as HTMLInputElement).value))}
      />
      <span class="da-num story-film-time"
        >${renderClock(second)} / ${renderClock(FILM.length)}</span
      >`;
  }

  private renderSound() {
    const label = this.isLoud
      ? translateText("film.sound_off")
      : translateText("film.sound_on");
    return html`<button
      type="button"
      class="da-btn is-round"
      title=${label}
      aria-label=${label}
      aria-pressed=${this.isLoud}
      ?disabled=${this.show === null}
      @click=${() => this.setLoud(!this.isLoud)}
    >
      <of-icon name=${this.isLoud ? "sound" : "sound-off"} size="20"></of-icon>
    </button>`;
  }

  /** One line about the video, or none. */
  private says(): string {
    if (this.saving !== null) {
      const percent = Math.round(this.saving * 100);
      return this.way === "record"
        ? translateText("film.saving_live", { percent })
        : translateText("film.saving", { percent });
    }
    if (this.hasFailed) return translateText("film.failed");
    if (this.file !== null) {
      const size = Math.max(1, Math.round(this.file.size / 1e6));
      return translateText("film.saved", { size });
    }
    return this.way === null ? translateText("film.unable") : "";
  }

  private renderSave() {
    if (this.saving !== null) {
      return html`<button
        type="button"
        class="da-btn"
        @click=${() => this.taken?.abort()}
      >
        ${translateText("film.cancel")}
      </button>`;
    }
    if (this.way === null) return nothing;
    return html`
      ${
        this.canSend
          ? html`<button
              type="button"
              class="da-btn"
              @click=${() => void this.send()}
            >
              <of-icon name="share" size="18"></of-icon>
              ${translateText("film.send")}
            </button>`
          : nothing
      }
      <button
        type="button"
        class="da-btn is-pri"
        ?disabled=${this.show === null || this.way === undefined}
        @click=${() => void this.save()}
      >
        <of-icon name="export" size="18"></of-icon>
        ${translateText("film.save")}
      </button>
    `;
  }
}

const STYLE = `
.story-film-frame {
  position: relative;
  width: min(1280px, calc(100vw - 72px), calc((100dvh - 204px) * 16 / 9));
  min-width: 260px;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  border-radius: var(--da-radius-sm, 8px);
  background: #170f19;
  box-shadow: 0 0 0 1px var(--da-line), 0 8px 26px rgb(0 0 0 / 0.3);
  cursor: pointer;
}
.story-film-frame canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.story-film-wait {
  display: grid;
  place-items: center;
  margin: 0;
  min-height: 100%;
  padding: 24px;
  text-align: center;
}
.story-film-frame .story-film-wait { color: #f0ce80; }
.story-film-bar {
  display: flex;
  align-items: center;
  gap: 12px;
}
.story-film-bar .da-btn { flex: none; }
.story-film-line {
  flex: 1;
  min-width: 60px;
  margin: 0;
}
input.story-film-line[type="range"]::-webkit-slider-runnable-track {
  background: linear-gradient(
    90deg,
    var(--da-acc) var(--at, 0%),
    var(--da-track) var(--at, 0%)
  );
}
.story-film-time {
  flex: none;
  font-size: 15px;
}
.story-film-says {
  min-height: 1.4em;
  margin: -4px 0 -6px;
  font-size: 14px;
  text-align: end;
  color: var(--da-sub);
}
@media (max-width: 720px) {
  .story-film-bar { flex-wrap: wrap; justify-content: flex-end; }
}
`;
