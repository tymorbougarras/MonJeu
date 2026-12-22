import { html, nothing, type TemplateResult } from "lit";
import { customElement, state } from "lit/decorators.js";
import type { OfIconName } from "../../components/OfIcon";
import { TogglePerformanceOverlayEvent } from "../../InputHandler";
import { translateText } from "../../Utils";
import { download, makeReport, openReport } from "../BugReport";
import { EYES, type Eye } from "../CheatEyes";
import { CheatTab } from "./CheatTab";
import { action, empty, flip, group, sheet } from "./parts";

const EYE_ICONS: Record<Eye, OfIconName> = {
  submarines: "submarine",
  ranges: "target",
  reloads: "clock",
  numbers: "gold",
};

/** "Tools": see everything, and tell of a bug. */
@customElement("cheat-tab-tools")
export class ToolsTab extends CheatTab {
  /** Kept over a change of tab. */
  private static note = "";
  private static picture: File | null = null;

  @state() private working = false;
  @state() private over = false;
  private preview: string | null = null;

  connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener("paste", this.onPaste);
    this.show(ToolsTab.picture);
  }

  disconnectedCallback(): void {
    this.removeEventListener("paste", this.onPaste);
    if (this.preview !== null) URL.revokeObjectURL(this.preview);
    this.preview = null;
    super.disconnectedCallback();
  }

  render() {
    return html`${this.eyes()} ${this.report()} ${this.speed()}`;
  }

  private eyes(): TemplateResult {
    const { eyes } = this.desk;
    return group(
      translateText("cheat_panel.group.eyes"),
      sheet(
        EYES.map((eye) =>
          flip(
            EYE_ICONS[eye],
            translateText(`cheat_panel.eyes.${eye}`),
            translateText(`cheat_panel.eyes.${eye}_hint`),
            eyes.has(eye),
            () => eyes.toggle(eye),
          ),
        ),
      ),
      action(
        translateText(
          eyes.list().length === 0
            ? "cheat_panel.eyes.all_on"
            : "cheat_panel.eyes.all_off",
        ),
        () => eyes.set(eyes.list().length === 0 ? EYES : []),
        { icon: "eye", kind: "quiet" },
      ),
    );
  }

  // ---------------------------------------------------------------- report

  private show(picture: File | null): void {
    ToolsTab.picture = picture;
    if (this.preview !== null) URL.revokeObjectURL(this.preview);
    this.preview = picture === null ? null : URL.createObjectURL(picture);
    this.requestUpdate();
  }

  private onPaste = (e: ClipboardEvent): void => {
    const picture = pictureIn(e.clipboardData?.files);
    if (picture === null) return;
    e.preventDefault();
    this.show(picture);
  };

  private report(): TemplateResult {
    const refusal = this.travel.refusal();
    const { picture } = ToolsTab;
    return group(
      translateText("cheat_panel.group.report"),
      html`<p class="ct-lead">${translateText("cheat_panel.report.lead")}</p>
        ${
          refusal !== null
            ? empty(refusal)
            : html`<textarea
                  class="ct-note"
                  rows="3"
                  maxlength="4000"
                  placeholder=${translateText("cheat_panel.report.note")}
                  .value=${ToolsTab.note}
                  @input=${(e: Event) =>
                    (ToolsTab.note = (e.target as HTMLTextAreaElement).value)}
                ></textarea>
                <label
                  class="ct-drop ${this.over ? "is-over" : ""} ${picture === null ? "" : "is-full"}"
                  @dragover=${(e: DragEvent) => {
                    e.preventDefault();
                    this.over = true;
                  }}
                  @dragleave=${() => (this.over = false)}
                  @drop=${(e: DragEvent) => {
                    e.preventDefault();
                    this.over = false;
                    this.show(pictureIn(e.dataTransfer?.files) ?? picture);
                  }}
                >
                  ${
                    this.preview === null
                      ? html`<of-icon name="camera" .size=${16}></of-icon>`
                      : html`<img src=${this.preview} alt="" />`
                  }
                  <span>
                    ${
                      picture === null
                        ? translateText("cheat_panel.report.picture")
                        : translateText("cheat_panel.report.picture_there")
                    }
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    @change=${(e: Event) => {
                      const input = e.target as HTMLInputElement;
                      this.show(pictureIn(input.files) ?? picture);
                      input.value = "";
                    }}
                  />
                </label>
                <div class="ct-actions">
                  ${action(
                    translateText(
                      this.working
                        ? "cheat_panel.report.working"
                        : "cheat_panel.report.make",
                    ),
                    () => void this.make(),
                    {
                      icon: "export",
                      kind: "main",
                      disabled: this.working || this.desk.busy,
                    },
                  )}
                  ${
                    picture === null
                      ? nothing
                      : action(
                          translateText("cheat_panel.report.no_picture"),
                          () => this.show(null),
                          { icon: "close" },
                        )
                  }
                </div>`
        }
        <label class="ct-btn ct-open">
          <of-icon name="file" .size=${13}></of-icon>
          <span>${translateText("cheat_panel.report.open")}</span>
          <input
            type="file"
            accept=".zip,.sovsave,.gz"
            @change=${(e: Event) => {
              const input = e.target as HTMLInputElement;
              const file = input.files?.[0];
              input.value = "";
              if (file !== undefined) void openReport(file, this.desk);
            }}
          />
        </label>`,
    );
  }

  private async make(): Promise<void> {
    this.working = true;
    try {
      const report = await makeReport(
        this.desk,
        ToolsTab.note,
        ToolsTab.picture,
      );
      download(report);
      ToolsTab.note = "";
      this.show(null);
      this.desk.say(
        translateText("cheat_panel.report.made", { name: report.name }),
        "good",
      );
    } catch (err) {
      console.error("The bug report could not be made", err);
      this.desk.say(translateText("cheat_panel.report.failed"), "bad");
    }
    this.working = false;
  }

  // ----------------------------------------------------------------- speed

  private speed(): TemplateResult {
    return group(
      translateText("cheat_panel.group.speed"),
      html`<p class="ct-lead">${translateText("cheat_panel.speed_lead")}</p>
        ${action(
          translateText("cheat_panel.speed_button"),
          () =>
            this.desk.place.eventBus.emit(new TogglePerformanceOverlayEvent()),
          { icon: "gauge" },
        )}`,
    );
  }
}

function pictureIn(files: FileList | null | undefined): File | null {
  return [...(files ?? [])].find((f) => f.type.startsWith("image/")) ?? null;
}
