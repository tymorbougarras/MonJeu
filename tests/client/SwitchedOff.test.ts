import * as fs from "fs";
import * as path from "path";
import { afterEach, describe, expect, it } from "vitest";
import { modalRouter } from "../../src/client/ModalRouter";
import {
  isSwitchedOffHash,
  SWITCHED_OFF_PAGES,
} from "../../src/client/sovnation/SwitchedOff";

/** Pages switched off in SovNation don't open by their address either. */
describe("Switched off pages", () => {
  afterEach(() => {
    history.replaceState(null, "", "/");
    document.body.replaceChildren();
  });

  it("opens nothing for a page taken off the router", async () => {
    const opened: string[] = [];
    if (customElements.get("off-modal") === undefined) {
      customElements.define(
        "off-modal",
        class extends HTMLElement {
          open() {
            opened.push(this.localName);
          }
        },
      );
    }
    document.body.append(document.createElement("off-modal"));
    modalRouter.register("off", { tag: "off-modal" });
    modalRouter.unregister("off");
    history.replaceState(null, "", "/#modal=off");
    expect(modalRouter.routeFromHash()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    expect(opened).toEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("leaves only the pages SovNation shows", () => {
    const main = fs.readFileSync(
      path.join(__dirname, "../../src/client/Main.ts"),
      "utf8",
    );
    const registered = [
      ...main.matchAll(/modalRouter\.register\(\s*"([^"]+)"/g),
    ].map((m) => m[1]);
    expect(registered).toEqual(expect.arrayContaining([...SWITCHED_OFF_PAGES]));
    expect(registered.filter((p) => !SWITCHED_OFF_PAGES.includes(p))).toEqual([
      "settings",
      "help",
      "single-player",
      "troubleshooting",
    ]);
  });

  it("knows the other addresses that lead there", () => {
    expect(isSwitchedOffHash("#affiliate=abc")).toBe(true);
    expect(isSwitchedOffHash("#scenario-editor")).toBe(true);
    expect(isSwitchedOffHash("#modal=settings")).toBe(false);
    expect(isSwitchedOffHash("#refresh")).toBe(false);
    expect(isSwitchedOffHash("")).toBe(false);
  });
});
