import "../../../src/client/components/baseComponents/setting/SettingKeybind";
import type { SettingKeybind } from "../../../src/client/components/baseComponents/setting/SettingKeybind";
import { smoothFold } from "../../../src/client/hud/layers/lib/ghostLeave";
import { showInGameConfirm } from "../../../src/client/InGameModal";
import { cueAsked, setCuePlayer } from "../../../src/client/sound/CuePlayer";
import { installDeskSounds } from "../../../src/client/sound/DeskSounds";
import { DaFold } from "../../../src/client/sovnation/DaFold";

/** SovNation: what opens, folds, asks and answers in the interface, heard the
 *  same with the mouse and with the keyboard. */
describe("the windows of the interface", () => {
  let cues: string[];
  let off: () => void;
  const after = (ms = 5) => new Promise((r) => setTimeout(r, ms));
  const heard = async () => {
    await after();
    return cues.splice(0);
  };
  const click = (el: Element) => {
    el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  };
  const key = (code: string, el: EventTarget = window) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", { code, key: code, bubbles: true }),
    );

  beforeEach(() => {
    cues = [];
    // Like the mixer, which counts what it is asked for.
    setCuePlayer({
      play: (cue) => {
        cueAsked();
        cues.push(cue);
      },
      preload: () => {},
      stop: () => {},
    });
    off = installDeskSounds();
  });
  afterEach(() => {
    off();
    setCuePlayer(null);
    document.body.innerHTML = "";
  });

  it("a question opens; yes is a stamp, no only closes it", async () => {
    const button = document.createElement("button");
    document.body.append(button);
    const asked: { answer?: Promise<boolean> } = {};
    button.onclick = () => {
      asked.answer = showInGameConfirm("Leave the game?");
    };
    click(button);
    expect(await heard()).toEqual(["ui/open"]);
    click(document.querySelector("[data-ask-confirm]")!);
    expect(await asked.answer).toBe(true);
    expect(await heard()).toEqual(["ui/confirm"]);

    click(button);
    expect(await heard()).toEqual(["ui/open"]);
    click(document.querySelector("[data-ask-cancel]")!);
    expect(await asked.answer).toBe(false);
    expect(await heard()).toEqual(["ui/close"]);

    click(button);
    expect(await heard()).toEqual(["ui/open"]);
    key("Escape", document.activeElement!);
    expect(await asked.answer).toBe(false);
    expect(await heard()).toEqual(["ui/close"]);
  });

  it("a new key is stamped, and only its refusal's message is heard", async () => {
    const setting = document.createElement("setting-keybind") as SettingKeybind;
    setting.value = setting.defaultKey = "Space";
    document.body.append(setting);
    await setting.updateComplete;
    const cap = setting.querySelector(".sn-keycap")!;
    click(cap);
    expect(await heard()).toEqual(["ui/tap"]);
    key("KeyV", cap);
    expect(await heard()).toEqual(["ui/confirm"]);

    setting.addEventListener("change", () => {
      setting.value = "KeyV";
      window.dispatchEvent(
        new CustomEvent("show-message", { detail: { color: "red" } }),
      );
    });
    click(cap);
    expect(await heard()).toEqual(["ui/tap"]);
    key("KeyB", cap);
    expect(await heard()).toEqual(["ui/refuse"]);
  });

  it("what a button unfolds slides out, then back", async () => {
    const button = document.createElement("button");
    document.body.append(button);
    const host = {
      addController() {},
      removeController() {},
      requestUpdate() {},
      updateComplete: Promise.resolve(true),
    };
    const fold = new DaFold(host, () => null);
    button.onclick = () => fold.toggle();
    click(button);
    expect(await heard()).toEqual(["ui/open"]);
    click(button);
    expect(await heard()).toEqual(["ui/close"]);

    let open = false;
    button.onclick = () =>
      void smoothFold(host, null, !open, () => (open = !open));
    click(button);
    expect(await heard()).toEqual(["ui/open"]);
    click(button);
    expect(await heard()).toEqual(["ui/close"]);
  });
});
