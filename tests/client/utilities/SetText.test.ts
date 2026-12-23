import { describe, expect, it } from "vitest";
import { setText } from "../../../src/client/utilities/SetText";

/** Runs `change`, and says how many nodes came or went meanwhile. */
function comings(el: Element, change: () => void): number {
  const seen = new MutationObserver(() => {});
  seen.observe(el, { childList: true, subtree: true });
  change();
  return seen.takeRecords().length;
}

describe("setText", () => {
  it("changes a figure without any node coming or going", () => {
    const el = document.createElement("b");
    setText(el, "12 %");
    const first = el.firstChild;
    expect(comings(el, () => setText(el, "13 %"))).toBe(0);
    expect(comings(el, () => setText(el, ""))).toBe(0);
    expect(el.textContent).toBe("");
    expect(comings(el, () => setText(el, "14 %"))).toBe(0);
    expect(el.textContent).toBe("14 %");
    expect(el.firstChild).toBe(first);
  });

  it("replaces whatever else was there", () => {
    const el = document.createElement("b");
    el.innerHTML = "<i>old</i> words";
    setText(el, "new");
    expect(el.innerHTML).toBe("new");
    el.append("er");
    setText(el, "new");
    expect(el.textContent).toBe("new");
  });
});
