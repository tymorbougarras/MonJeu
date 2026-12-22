import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import { downloadBlob } from "../../replay/ReplayExport";
import { onDaChange } from "../../sovnation/Da";
import { translateText } from "../../Utils";
import type { FilmSource } from "../film/FilmSource";
import { canSend, sendFile } from "../SendFile";
import { FrontPageOutEvent } from "../StoryEvents";
import { StoryStage } from "../StoryStage";
import { type PageShow, pageOf } from "./PageShow";

/**
 * The front page of the game: printed, then put on the table. A click brings
 * it closer to be read; it can be kept as a picture, and sent.
 */
@customElement("story-page")
export class PageScreen extends StoryStage {
  source: FilmSource | null = null;

  @state() private show: PageShow | null = null;
  @state() private isMissing = false;
  @state() private isClose = false;
  @state() private hasFailed = false;
  @state() private isSaved = false;
  private file: File | null = null;
  private forget: () => void = () => {};

  protected heading(): string {
    return translateText("front_page.title");
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Another art direction has another page.
    this.forget = onDaChange(() => void this.print(false));
    void this.print(true);
  }

  disconnectedCallback(): void {
    this.forget();
    super.disconnectedCallback();
  }

  private async print(isNew: boolean): Promise<void> {
    const { source } = this;
    if (source === null) return;
    // The box first, then the work.
    await new Promise((next) => requestAnimationFrame(() => setTimeout(next)));
    try {
      const { game, chronicler, view, eventBus } = source;
      const show = chronicler.isWorthTelling
        ? await pageOf(game, chronicler, view)
        : null;
      if (!this.isConnected) return;
      this.show = show;
      this.isMissing = show === null;
      this.file = null;
      this.isSaved = false;
      if (show === null) return;
      show.canvas.setAttribute("role", "img");
      show.canvas.setAttribute(
        "aria-label",
        `${show.page.headline}. ${show.page.deck}`,
      );
      if (isNew) eventBus.emit(new FrontPageOutEvent());
    } catch (e) {
      console.warn("no front page of this game", e);
      this.isMissing = true;
    }
  }

  /** The picture as a file, made once. */
  private async picture(): Promise<File> {
    if (this.file !== null) return this.file;
    const { canvas, minutes } = this.show!;
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, "image/png"),
    );
    if (blob === null) throw new Error("no picture of the page");
    const name = `sovnation-${translateText("front_page.file")}-${minutes}min.png`;
    return (this.file = new File([blob], name, { type: "image/png" }));
  }

  private async save(): Promise<void> {
    this.hasFailed = false;
    try {
      const file = await this.picture();
      downloadBlob(file, file.name);
      this.isSaved = true;
      this.requestUpdate();
    } catch (e) {
      console.warn("the front page could not be saved", e);
      this.hasFailed = true;
    }
  }

  private says(): string {
    if (this.hasFailed) return translateText("front_page.failed");
    return this.isSaved ? translateText("front_page.saved") : "";
  }

  protected content(): TemplateResult {
    const { show, isClose } = this;
    if (this.isMissing || show === null) {
      return html`<style>
          ${STYLE}
        </style>
        <div class="story-page-desk">
          <p class="story-page-wait da-note" role="status">
            ${
              this.isMissing
                ? translateText("front_page.none")
                : translateText("front_page.making")
            }
          </p>
        </div>`;
    }
    const closer = isClose
      ? translateText("front_page.smaller")
      : translateText("front_page.bigger");
    return html`
      <style>
        ${STYLE}
      </style>
      <div
        class="story-page-desk ${isClose ? "is-close" : ""}"
        tabindex=${isClose ? 0 : nothing}
      >
        <div
          class="story-page-sheet"
          @click=${() => (this.isClose = !isClose)}
          title=${closer}
        >
          ${show.canvas}
        </div>
      </div>
      <div class="story-page-bar">
        <p class="da-note story-page-says" role="status" aria-live="polite">
          ${this.says()}
        </p>
        <button
          type="button"
          class="da-btn"
          aria-pressed=${isClose}
          @click=${() => (this.isClose = !isClose)}
        >
          <of-icon name=${isClose ? "minus" : "search"} size="18"></of-icon>
          ${closer}
        </button>
        ${
          canSend(this.file)
            ? html`<button
                type="button"
                class="da-btn"
                @click=${() =>
                  void sendFile(this.file!, translateText("front_page.title"))}
              >
                <of-icon name="share" size="18"></of-icon>
                ${translateText("front_page.send")}
              </button>`
            : nothing
        }
        <button
          type="button"
          class="da-btn is-pri"
          @click=${() => void this.save()}
        >
          <of-icon name="export" size="18"></of-icon>
          ${translateText("front_page.save")}
        </button>
      </div>
    `;
  }
}

/** The press gives the sheet in four goes, then it lands on the desk: the
 *  times of its sound (state/front-page). */
const STYLE = `
.story-page-desk {
  --high: calc(100dvh - 176px);
  --sheet: calc(var(--high) - 40px);
  box-sizing: border-box;
  display: grid;
  place-items: start center;
  width: min(max(560px, calc(var(--sheet) * 0.766 + 96px)), calc(100vw - 72px));
  height: var(--high);
  padding: 16px 24px 24px;
  overflow: hidden;
  outline: none;
  border-radius: 10px;
  background: rgb(24 14 4 / 0.16);
  box-shadow: inset 0 2px 10px rgb(24 14 4 / 0.16);
}
.story-page-sheet {
  height: var(--sheet);
  aspect-ratio: 1440 / 1880;
  max-width: 100%;
  cursor: zoom-in;
  animation:
    story-page-out 0.8s steps(4) both,
    story-page-lands 0.42s 0.8s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}
.story-page-sheet canvas {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  box-shadow: 0 14px 34px rgb(0 0 0 / 0.34), 0 2px 6px rgb(0 0 0 / 0.24);
}
.story-page-desk.is-close {
  width: min(1180px, calc(100vw - 72px));
  overflow-y: auto;
}
.story-page-desk.is-close .story-page-sheet {
  width: min(100%, 1080px);
  height: auto;
  cursor: zoom-out;
}
@keyframes story-page-out {
  from { clip-path: inset(0 -40px 100% -40px); }
  to { clip-path: inset(0 -40px -60px -40px); }
}
@keyframes story-page-lands {
  from { transform: scale(1.045) rotate(-1.1deg); }
  to { transform: none; }
}
:root.reduce-motion .story-page-sheet { animation: none; }
.story-page-wait {
  align-self: center;
  margin: 0;
  padding: 24px;
  text-align: center;
}
.story-page-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.story-page-says {
  flex: 1;
  margin: 0;
  font-size: 14px;
  color: var(--da-sub);
}
`;
