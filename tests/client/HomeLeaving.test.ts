import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebGLGate } from "../../src/client/components/WebGLGate";
import { saveDa } from "../../src/client/sovnation/Da";
import { openDaChooser } from "../../src/client/sovnation/DaChooser";
import type { SovCountryPicker } from "../../src/client/sovnation/SovCountryPicker";
import "../../src/client/sovnation/SovCountryPicker";

/** The full-screen choices and the country list, while they leave. */
describe("What closes on the homepage", () => {
  /** Ends the exits being played; a cancelled one ends in an error. */
  let ends: (() => void)[];
  let cancels: (() => void)[];

  beforeEach(() => {
    localStorage.clear();
    saveDa("atlas");
    ends = [];
    cancels = [];
    // jsdom plays no animation: ones that end when the test says so.
    Object.assign(HTMLElement.prototype, {
      animate: () => ({
        finished: new Promise<void>((resolve, reject) => {
          ends.push(resolve);
          cancels.push(() => reject(new Error("cancelled")));
        }),
      }),
      getAnimations: () => cancels.map((cancel) => ({ cancel })),
      showPopover: () => {},
      scrollIntoView: () => {},
    });
  });

  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
    for (const key of [
      "animate",
      "getAnimations",
      "showPopover",
      "scrollIntoView",
    ]) {
      Reflect.deleteProperty(HTMLElement.prototype, key);
    }
  });

  it("the style chooser takes one choice, and keeps the clicks to the end", async () => {
    openDaChooser();
    const chooser = document.querySelector("sov-da-chooser")!;
    await (chooser as unknown as { updateComplete: Promise<unknown> })
      .updateComplete;
    const card = (da: string) =>
      chooser.querySelector<HTMLElement>(`.da-chooser-card[data-da="${da}"]`)!;
    card("crise").click();
    // The second click of a double one, and a pointer that goes on moving.
    card("dossier").click();
    card("dossier").dispatchEvent(new MouseEvent("mouseenter"));
    expect((chooser as HTMLElement).inert).toBeFalsy();
    await vi.waitFor(() => expect(ends).toHaveLength(1));
    expect(chooser.isConnected).toBe(true);
    ends[0]();
    await vi.waitFor(() => expect(chooser.isConnected).toBe(false));
    expect(document.documentElement.dataset.da).toBe("crise");
    expect(localStorage.getItem("sovnation:da")).toBe("crise");
  });

  it("the graphics card page goes once, however many clicks", async () => {
    const gate = new WebGLGate();
    gate.status = "limited";
    document.body.append(gate);
    await gate.updateComplete;
    const go = gate.querySelector("button")!;
    go.click();
    go.click();
    expect(ends).toHaveLength(1);
    ends[0]();
    await vi.waitFor(() => expect(gate.isConnected).toBe(false));
  });

  describe("the country list", () => {
    let picker: SovCountryPicker;
    const button = () =>
      picker.querySelector<HTMLElement>(".sn-country-current")!;
    const panel = () => picker.querySelector<HTMLElement>(".sn-country-panel");

    beforeEach(async () => {
      picker = document.createElement("sov-country-picker") as SovCountryPicker;
      document.body.append(picker);
      await picker.updateComplete;
      button().click();
      await picker.updateComplete;
    });

    it("gives the keyboard back to its button once a country is taken", async () => {
      const search = picker.querySelector<HTMLInputElement>("input")!;
      expect(document.activeElement).toBe(search);
      search.value = "franc";
      search.dispatchEvent(new Event("input"));
      await picker.updateComplete;
      const enter = new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      });
      search.dispatchEvent(enter);
      expect(document.activeElement).toBe(button());
      // The same key would press the button, and open the list again.
      expect(enter.defaultPrevented).toBe(true);
      await picker.updateComplete;
      ends[0]();
      await vi.waitFor(() => expect(panel()).toBeNull());
    });

    it("stays, whole, when it is opened again while it leaves", async () => {
      button().click();
      await picker.updateComplete;
      expect(panel()?.inert).toBe(true);
      button().click();
      await picker.updateComplete;
      expect(panel()?.inert).toBe(false);
      // Its exit was cancelled: the end of it takes nothing away.
      await Promise.resolve();
      await picker.updateComplete;
      expect(panel()).not.toBeNull();
      expect(button().getAttribute("aria-expanded")).toBe("true");
    });
  });
});
