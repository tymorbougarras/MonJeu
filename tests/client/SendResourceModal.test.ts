import { afterEach, describe, expect, it } from "vitest";
import "../../src/client/hud/layers/SendResourceModal";
import type { SendResourceModal } from "../../src/client/hud/layers/SendResourceModal";

const player = (over: object) => ({
  isAlive: () => true,
  name: () => "Chad",
  displayName: () => "Chad",
  troops: () => 100,
  gold: () => 0n,
  ...over,
});

async function open(room: number) {
  const el = document.createElement("send-resource-modal") as SendResourceModal;
  Object.assign(el, {
    open: true,
    mode: "troops",
    total: 1000,
    myPlayer: player({ troops: () => 1000 }),
    target: player({}),
    gameView: { config: () => ({ maxTroops: () => 100 + room }) },
    eventBus: null,
    uiState: { attackRatio: 0.5 },
    heading: "Send soldiers",
  });
  document.body.appendChild(el);
  await el.updateComplete;
  return el;
}

describe("sending soldiers", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("shows what goes, and what stays, as the share changes", async () => {
    const el = await open(100000);
    const sum = () =>
      el.querySelector("[data-gift-amount]")!.textContent!.trim();
    const before = sum();
    const presets = el.querySelectorAll<HTMLButtonElement>(".sov-gift-preset");
    presets[presets.length - 1].click();
    await el.updateComplete;
    expect(sum()).not.toBe(before);
    expect(presets[presets.length - 1].getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(el.querySelector(".sov-gift-note")).toBeNull();
  });

  it("says why nothing can go to an ally whose army is full", async () => {
    const el = await open(0);
    expect(el.querySelector(".sov-gift-note")).not.toBeNull();
    expect(
      el.querySelector<HTMLButtonElement>("[data-gift-send]")!.disabled,
    ).toBe(true);
  });

  it("closes on Escape without the key reaching the game", async () => {
    const el = await open(1000);
    let closed = 0;
    let heard = 0;
    el.addEventListener("close", () => closed++);
    const game = () => heard++;
    window.addEventListener("keydown", game);
    el.querySelector('[role="dialog"]')!.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    window.removeEventListener("keydown", game);
    expect(closed).toBe(1);
    expect(heard).toBe(0);
  });
});
