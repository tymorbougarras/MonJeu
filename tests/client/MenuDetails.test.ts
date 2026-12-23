import { html, LitElement } from "lit";
import { customElement, property } from "lit/decorators.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OModal } from "../../src/client/components/baseComponents/Modal";
import "../../src/client/components/baseComponents/setting/SettingKeybind";
import type { SettingKeybind } from "../../src/client/components/baseComponents/setting/SettingKeybind";
import "../../src/client/components/baseComponents/setting/SettingSelect";
import type { SettingSelect } from "../../src/client/components/baseComponents/setting/SettingSelect";
import { BaseModal } from "../../src/client/components/BaseModal";
import { DaFold } from "../../src/client/sovnation/DaFold";

/** SovNation: the small moments of the menus: leaving, folding, refusing. */

@customElement("test-leaving-modal")
class TestLeavingModal extends BaseModal {
  @property() words = "before";
  protected renderBody() {
    return html`<p id="words">${this.words}</p>`;
  }
}

@customElement("test-folding-page")
class TestFoldingPage extends LitElement {
  fold = new DaFold(this, () => this.querySelector("#block"));
  createRenderRoot() {
    return this;
  }
  render() {
    return this.fold.shown ? html`<div id="block"></div>` : html``;
  }
}

/** An `animate` that ends when the test says so. */
function slowMotion() {
  const ends: (() => void)[] = [];
  const animate = vi.fn(() => ({
    finished: new Promise<void>((done) => ends.push(done)),
    cancel: () => {},
  }));
  Object.assign(Element.prototype, { animate, getAnimations: () => [] });
  return {
    animate,
    async end() {
      for (const done of ends.splice(0)) done();
      for (let i = 0; i < 6; i++) await Promise.resolve();
    },
  };
}

afterEach(() => {
  document.body.replaceChildren();
  delete (Element.prototype as { animate?: unknown }).animate;
  delete (Element.prototype as { getAnimations?: unknown }).getAnimations;
});

describe("a window that closes", () => {
  let modal: TestLeavingModal;
  const windowOf = () => modal.querySelector("o-modal") as OModal;
  const drawn = () => windowOf().shadowRoot?.querySelector("aside") ?? null;

  beforeEach(async () => {
    modal = document.createElement("test-leaving-modal") as TestLeavingModal;
    document.body.append(modal);
    await modal.updateComplete;
  });

  it("is gone at once where nothing can be animated", async () => {
    modal.open();
    await windowOf().updateComplete;
    expect(drawn()).not.toBeNull();
    modal.close();
    await windowOf().updateComplete;
    expect(modal.isOpen()).toBe(false);
    expect(drawn()).toBeNull();
  });

  it("is closed for everyone, and drawn as it was until its exit ends", async () => {
    const motion = slowMotion();
    modal.open();
    await windowOf().updateComplete;
    modal.close();
    await windowOf().updateComplete;
    expect(modal.isOpen()).toBe(false);
    expect(drawn()?.hasAttribute("inert")).toBe(true);
    expect(motion.animate).toHaveBeenCalled();

    // What it says does not change while it goes.
    modal.words = "after";
    await Promise.resolve();
    await Promise.resolve();
    expect(modal.querySelector("#words")?.textContent).toBe("before");

    await motion.end();
    await windowOf().updateComplete;
    await modal.updateComplete;
    expect(drawn()).toBeNull();
    expect(modal.querySelector("#words")?.textContent).toBe("after");
  });

  it("stays when it is opened again while it leaves", async () => {
    const motion = slowMotion();
    modal.open();
    await windowOf().updateComplete;
    modal.close();
    await windowOf().updateComplete;
    modal.open();
    await motion.end();
    await windowOf().updateComplete;
    expect(modal.isOpen()).toBe(true);
    expect(drawn()?.hasAttribute("inert")).toBe(false);
  });
});

describe("the focus of a window over the game", () => {
  async function openAndClose(byKeyboard: boolean) {
    const opener = document.createElement("button");
    // jsdom can't tell a key from the mouse.
    vi.spyOn(opener, "matches").mockReturnValue(byKeyboard);
    const modal = document.createElement(
      "test-leaving-modal",
    ) as TestLeavingModal;
    document.body.append(opener, modal);
    await modal.updateComplete;
    const win = modal.querySelector("o-modal") as OModal;
    opener.focus();
    modal.open();
    await win.updateComplete;
    await Promise.resolve();
    expect(document.activeElement).toBe(win);
    expect(
      win.shadowRoot?.activeElement?.hasAttribute("data-modal-scroll"),
    ).toBe(true);
    modal.close();
    await modal.updateComplete;
    return document.activeElement === opener;
  }

  it("comes to the window, and goes back where the keyboard was", async () => {
    expect(await openAndClose(true)).toBe(true);
  });

  it("does not go back on a button the mouse pressed: Space is the game's", async () => {
    expect(await openAndClose(false)).toBe(false);
  });
});

describe("the keys of a window over the game", () => {
  it("stay in it, Escape aside, and its releases too once it is closed", async () => {
    const modal = document.createElement(
      "test-leaving-modal",
    ) as TestLeavingModal;
    document.body.append(modal);
    await modal.updateComplete;
    const heard: string[] = [];
    const game = (e: KeyboardEvent) => heard.push(`${e.type} ${e.code}`);
    window.addEventListener("keydown", game);
    window.addEventListener("keyup", game);
    const press = (type: "keydown" | "keyup", code: string, repeat = false) =>
      document.body.dispatchEvent(
        new KeyboardEvent(type, { code, key: code, bubbles: true, repeat }),
      );

    // Held since before it opened: the game must hear it come up.
    press("keydown", "KeyW");
    modal.open();
    press("keydown", "KeyW", true);
    press("keyup", "KeyW");
    press("keydown", "KeyZ");
    press("keyup", "KeyZ");
    press("keydown", "Digit1");
    press("keydown", "Escape");
    expect(modal.isOpen()).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(modal.isOpen()).toBe(false);
    press("keyup", "Digit1");
    press("keydown", "Digit1");
    press("keyup", "Digit1");
    expect(heard).toEqual([
      "keydown KeyW",
      "keyup KeyW",
      "keydown Escape",
      "keydown Digit1",
      "keyup Digit1",
    ]);
    window.removeEventListener("keydown", game);
    window.removeEventListener("keyup", game);
  });
});

describe("a block that folds", () => {
  it("answers its button at once and stays drawn while it folds", async () => {
    const page = document.createElement("test-folding-page") as TestFoldingPage;
    document.body.append(page);
    const motion = slowMotion();
    page.fold.toggle();
    await page.updateComplete;
    expect(page.querySelector("#block")).not.toBeNull();
    page.fold.toggle();
    await page.updateComplete;
    expect(page.fold.open).toBe(false);
    expect(page.querySelector("#block")).not.toBeNull();
    await motion.end();
    await page.updateComplete;
    expect(page.querySelector("#block")).toBeNull();
  });

  it("folds at once where nothing can be animated", async () => {
    const page = document.createElement("test-folding-page") as TestFoldingPage;
    document.body.append(page);
    page.fold.toggle();
    page.fold.toggle();
    await page.updateComplete;
    expect(page.fold.shown).toBe(false);
  });
});

describe("controls of the settings", () => {
  it("gives each list its own label", async () => {
    const lists = [0, 1].map(() => {
      const el = document.createElement("setting-select") as SettingSelect;
      el.label = "Size";
      el.options = [{ value: "a", label: "A" }];
      document.body.append(el);
      return el;
    });
    for (const el of lists) await el.updateComplete;
    const ids = lists.map((el) => el.querySelector("select")!.id);
    expect(ids[0]).not.toBe(ids[1]);
    expect(lists[1].querySelector("label")?.getAttribute("for")).toBe(ids[1]);
  });

  it("listens for a key, takes it, or shows that it was refused", async () => {
    const key = document.createElement("setting-keybind") as SettingKeybind;
    key.action = "toggleView";
    key.defaultKey = "Space";
    key.value = "Space";
    document.body.append(key);
    await key.updateComplete;
    const cap = () => key.querySelector<HTMLElement>(".sn-keycap")!;
    const press = async (code: string) => {
      cap().click();
      await key.updateComplete;
      expect(cap().classList).toContain("is-listening");
      cap().dispatchEvent(
        new KeyboardEvent("keydown", { code, key: "v", bubbles: true }),
      );
      await key.updateComplete;
      await key.updateComplete;
      expect(cap().classList).not.toContain("is-listening");
    };

    // The settings give the old key back: another order has this one.
    const refuse = (e: Event) => {
      key.value = (e as CustomEvent<{ prevValue: string }>).detail.prevValue;
    };
    key.addEventListener("change", refuse);
    await press("KeyV");
    expect(cap().classList).toContain("is-refused");
    expect(key.value).toBe("Space");

    key.removeEventListener("change", refuse);
    await press("KeyJ");
    expect(cap().classList).toContain("is-taken");
  });

  it("does not take the Enter that asked for a new key, held a little long", async () => {
    const key = document.createElement("setting-keybind") as SettingKeybind;
    key.defaultKey = "Space";
    key.value = "Space";
    document.body.append(key);
    await key.updateComplete;
    const changed = vi.fn();
    key.addEventListener("change", changed);
    const cap = () => key.querySelector<HTMLElement>(".sn-keycap")!;
    const enter = async (repeat: boolean) => {
      cap().dispatchEvent(
        new KeyboardEvent("keydown", { code: "Enter", key: "Enter", repeat }),
      );
      await key.updateComplete;
    };
    await enter(false);
    await enter(true);
    expect(changed).not.toHaveBeenCalled();
    expect(cap().classList).toContain("is-listening");
    await enter(false);
    expect(key.value).toBe("Enter");
  });
});
