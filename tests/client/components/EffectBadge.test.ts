import { afterEach, describe, expect, it } from "vitest";
import {
  badgeClock,
  EffectBadge,
} from "../../../src/client/components/EffectBadge";

async function mount(props: Partial<EffectBadge>): Promise<EffectBadge> {
  const el = document.createElement("effect-badge") as EffectBadge;
  Object.assign(el, { icon: "inf-embargo" }, props);
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}
const rim = (el: EffectBadge) => el.style.getPropertyValue("--eb-part");

describe("effect-badge", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is an element of the page", () => {
    expect(customElements.get("effect-badge")).toBe(EffectBadge);
  });

  it("writes the time left as a clock", () => {
    expect(badgeClock(48)).toBe("0:48");
    expect(badgeClock(97.2)).toBe("1:38");
    expect(badgeClock(-1)).toBe("0:00");
  });

  it("empties its rim with the time left, and blinks at the end", async () => {
    const el = await mount({ left: 45, total: 90 });
    expect(rim(el)).toBe("50.0%");
    expect(el.textContent).toContain("0:45");
    expect(el.hasAttribute("leaving")).toBe(false);
    el.left = 4;
    await el.updateComplete;
    expect(el.hasAttribute("leaving")).toBe(true);
  });

  it("keeps a full rim when there is no end, and says its label", async () => {
    const el = await mount({ label: "8.4M" });
    expect(rim(el)).toBe("100.0%");
    expect(el.hasAttribute("leaving")).toBe(false);
    expect(el.textContent).toContain("8.4M");
  });

  it("is an icon alone in a card's line", async () => {
    const el = await mount({ left: 45, total: 90, size: "small" });
    expect(el.querySelector("b")).toBeNull();
    expect(el.querySelector("of-icon")).not.toBeNull();
  });
});
