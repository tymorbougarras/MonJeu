import { EventBus } from "@sovnation/shared/EventBus";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  CloseRadialMenuEvent,
  RadialMenu,
  ringLayout,
} from "../../src/client/hud/layers/RadialMenu";
import type {
  WheelItem,
  WheelModel,
} from "../../src/client/hud/layers/WheelItems";
import {
  CloseViewEvent,
  FORWARDED_CLICK,
  FORWARDED_TOUCH_CLICK,
} from "../../src/client/InputHandler";
import { UserSettings } from "../../src/client/UserSettings";
import { applyReducedMotion } from "../../src/client/utilities/ReducedMotion";

/** SovNation: the right-click wheel itself, whatever is in it. */

const item = (id: string, extra: Partial<WheelItem> = {}): WheelItem => ({
  id,
  icon: `${id}.svg`,
  tone: "info",
  label: id,
  title: `about ${id}`,
  run: () => {},
  ...extra,
});

const model = (
  items: WheelItem[],
  centre: WheelItem = item("centre"),
): WheelModel => ({
  head: { name: "Spain", state: "at war", tone: "war" },
  centre,
  items,
});

function makeMenu(shown: WheelModel = model([item("peace"), item("info")])) {
  const eventBus = new EventBus();
  const menu = new RadialMenu(eventBus);
  menu.init();
  menu.setModel(shown);
  const overlay = document.querySelector<HTMLElement>(
    ".radial-menu-container",
  )!;
  const closes: CloseRadialMenuEvent[] = [];
  eventBus.on(CloseRadialMenuEvent, (e) => closes.push(e));
  return { eventBus, menu, overlay, closes };
}

function openMenu(shown?: WheelModel) {
  const made = makeMenu(shown);
  made.menu.showRadialMenu(500, 400);
  return made;
}

const button = (id: string) =>
  document.querySelector<HTMLButtonElement>(
    `.radial-menu-container [data-id="${id}"]`,
  )!;
const ids = () =>
  [...document.querySelectorAll<HTMLElement>(".sov-wheel-item")].map(
    (b) => b.dataset.id,
  );
const caption = () => document.querySelector(".sov-wheel-caption")!.textContent;

// A tap on the menu starts with a press on it; the menu ignores clicks
// whose press started before it opened.
function press(target: Element, pointerType = "mouse") {
  target.dispatchEvent(
    new PointerEvent("pointerdown", { pointerType, bubbles: true }),
  );
}
function click(target: Element, at = { clientX: 0, clientY: 0 }) {
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, ...at }));
}
function tap(target: Element, at?: { clientX: number; clientY: number }) {
  press(target);
  click(target, at);
}
function point(id: string) {
  button(id).dispatchEvent(new PointerEvent("pointerenter"));
}

afterEach(() => {
  delete (document as any).elementFromPoint;
  document.dispatchEvent(new CustomEvent("leave-lobby"));
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("the list beside the wheel", () => {
  const line = (id: string, extra: Partial<WheelItem> = {}) =>
    item(id, { label: "", title: `do ${id}`, why: `because ${id}`, ...extra });
  const withNow = (...now: WheelItem[]): WheelModel => ({
    ...model([item("peace"), item("bomb", { ring: () => [item("atom")] })]),
    now,
  });
  const rows = () =>
    [...document.querySelectorAll<HTMLElement>(".sov-wheel-row")].map(
      (row) =>
        `${row.dataset.id}${row.classList.contains("is-off") ? "-" : ""}`,
    );
  const list = () => document.querySelector(".sov-wheel-now")!;

  test("one click gives the order, and the list goes with the first ring", () => {
    const run = vi.fn();
    const { menu } = openMenu(withNow(line("repel", { run })));
    expect(list().classList.contains("is-shown")).toBe(true);
    expect(button("repel").textContent).toContain("because repel");
    menu.openSubMenu("bomb");
    expect(list().classList.contains("is-shown")).toBe(false);
    tap(button("back"));
    expect(list().classList.contains("is-shown")).toBe(true);
    tap(button("repel"));
    expect(run).toHaveBeenCalledOnce();
    expect(menu.isMenuVisible()).toBe(false);
  });

  test("no line moves while it is open: the old go grey, the new come below", () => {
    const run = vi.fn();
    const { menu } = openMenu(withNow(line("repel", { run }), line("mass")));
    menu.setModel(withNow(line("coast"), line("mass")));
    expect(rows()).toEqual(["repel-", "mass", "coast"]);
    tap(button("repel"));
    expect(run).not.toHaveBeenCalled();
    // Opened again, only what holds now.
    menu.hideRadialMenu();
    const later = performance.now() + 1000;
    vi.spyOn(performance, "now").mockReturnValue(later);
    menu.showRadialMenu(500, 400);
    vi.restoreAllMocks();
    expect(rows()).toEqual(["coast", "mass"]);
  });

  test("past three, the rest is one click away", () => {
    openMenu(withNow(...["a", "b", "c", "d", "e"].map((id) => line(id))));
    expect(document.querySelectorAll(".sov-wheel-row.is-extra")).toHaveLength(
      2,
    );
    const more = document.querySelector<HTMLElement>(".sov-wheel-more")!;
    expect(more.hidden).toBe(false);
    tap(more);
    expect(list().classList.contains("is-all")).toBe(true);
  });

  test("it goes to the side where the panels aren't", () => {
    const panel = document.createElement("div");
    document.body.appendChild(panel);
    vi.stubGlobal("innerWidth", 1400);
    (document as any).elementsFromPoint = (x: number) =>
      x > 700 ? [panel] : [document.body];
    const { menu } = makeMenu(withNow(line("repel")));
    menu.showRadialMenu(700, 400);
    expect((list() as HTMLElement).dataset.side).toBe("left");
    delete (document as any).elementsFromPoint;
    vi.unstubAllGlobals();
  });
});

describe("the rim", () => {
  function withShare(percent: number) {
    let now = percent;
    const made = openMenu();
    const set = vi.fn((next: number) => (now = next));
    const read = () =>
      made.menu.setModel({
        ...model([item("peace")]),
        share: { percent: now, title: "share", tone: "war", set },
      });
    read();
    const scroll = (deltaY: number, deltaMode = 0) => {
      const event = new WheelEvent("wheel", { deltaY, deltaMode });
      made.overlay.dispatchEvent(event);
      read();
    };
    return { set, scroll };
  }

  test("a notch of the mouse is five percent, up or down, to the next five", () => {
    const { set, scroll } = withShare(22);
    scroll(-100);
    expect(set).toHaveBeenLastCalledWith(25);
    scroll(-3, 1);
    expect(set).toHaveBeenLastCalledWith(30);
    scroll(100);
    expect(set).toHaveBeenLastCalledWith(25);
  });

  test("a trackpad's small steps add up, and the share stays within reach", () => {
    const { set, scroll } = withShare(95);
    scroll(-15);
    scroll(-15);
    expect(set).not.toHaveBeenCalled();
    scroll(-15);
    expect(set).toHaveBeenLastCalledWith(100);
    set.mockClear();
    scroll(-100);
    expect(set).not.toHaveBeenCalled();
  });

  test("over an order that takes something else, it is that share", () => {
    const { menu, overlay } = openMenu();
    const army = vi.fn();
    const ships = vi.fn();
    const share = (percent: number, set: (n: number) => void, label?: string) =>
      ({ percent, set, label, title: "share", tone: "sea" }) as const;
    menu.setModel({
      ...model([{ ...item("support"), share: share(50, ships, "2 ships") }]),
      share: share(20, army),
    });
    const bead = document.querySelector(".sov-wheel-bead")!;
    const button = document.querySelector('[data-id="support"]')!;
    const scroll = () =>
      overlay.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    button.dispatchEvent(new Event("pointerenter"));
    expect(bead.textContent).toBe("2 ships");
    scroll();
    expect(ships).toHaveBeenLastCalledWith(55);
    button.dispatchEvent(new Event("pointerleave"));
    scroll();
    expect(army).toHaveBeenLastCalledWith(25);
  });

  test("an order that can't be given says why on its button", () => {
    const { menu } = openMenu();
    const support = { ...item("support"), off: "In full.", snag: "no war" };
    menu.setModel(model([support]));
    const button = document.querySelector('[data-id="support"]')!;
    expect(button.classList.contains("is-snag")).toBe(true);
    expect(button.querySelector(".sov-wheel-note")!.textContent).toBe("no war");
  });

  test("a wheel without a share has no bead to turn", () => {
    const { overlay } = openMenu();
    overlay.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 }));
    expect(
      document.querySelector(".sov-wheel")!.classList.contains("has-share"),
    ).toBe(false);
  });
});

describe("a tap beside the wheel", () => {
  // jsdom has no layout, so there is no element under a point to forward to.
  function buildBarButton(through = true) {
    const layer = document.createElement("div");
    if (through) layer.setAttribute("data-radial-click-through", "");
    const below = document.createElement("button");
    layer.appendChild(below);
    document.body.appendChild(layer);
    const clicks: any[] = [];
    below.addEventListener("click", (event) => clicks.push(event));
    (document as any).elementFromPoint = () => below;
    return clicks;
  }

  test("closes it and reaches the build bar below", () => {
    const { menu, overlay, closes } = openMenu();
    const clicks = buildBarButton();

    tap(overlay, { clientX: 10, clientY: 20 });

    expect(menu.isMenuVisible()).toBe(false);
    expect(closes).toHaveLength(1);
    expect(clicks).toHaveLength(1);
    expect([clicks[0].clientX, clicks[0].clientY]).toEqual([10, 20]);
    // The layer has to be able to tell a forwarded tap from a real press.
    expect(clicks[0][FORWARDED_CLICK]).toBe(true);
    expect(clicks[0][FORWARDED_TOUCH_CLICK]).toBeUndefined();
  });

  test("is still a touch once forwarded", () => {
    const { overlay } = openMenu();
    const clicks = buildBarButton();
    press(overlay, "touch");
    click(overlay);
    expect(clicks[0][FORWARDED_TOUCH_CLICK]).toBe(true);
  });

  test("on the map only closes it", () => {
    const { menu, overlay } = openMenu();
    const clicks = buildBarButton(false);
    tap(overlay);
    expect(clicks).toHaveLength(0);
    expect(menu.isMenuVisible()).toBe(false);
  });

  test("a click on an item never reaches what is below", () => {
    openMenu();
    const clicks = buildBarButton();
    tap(button("info"));
    expect(clicks).toHaveLength(0);
  });

  test("a second right click closes it", () => {
    const { menu, overlay } = openMenu();
    overlay.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true }));
    expect(menu.isMenuVisible()).toBe(false);
  });
});

// A touch tap on the map opens the wheel on pointerup, and that tap's click
// arrives after the wheel is up. It must not close it or pick an item.
describe("the tap that opened the wheel", () => {
  test("does not close it, nor pick an item", () => {
    const run = vi.fn();
    const { menu, overlay } = openMenu(model([item("peace", { run })]));
    click(overlay);
    click(button("peace"));
    expect(menu.isMenuVisible()).toBe(true);
    expect(run).not.toHaveBeenCalled();

    tap(button("peace"));
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("a press from before it was last opened does not count", () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const { menu, overlay } = openMenu();
    press(overlay);
    menu.hideRadialMenu();
    vi.advanceTimersByTime(1000);
    menu.showRadialMenu(500, 400);
    click(overlay);
    expect(menu.isMenuVisible()).toBe(true);
  });
});

describe("closing", () => {
  // The country's sheet closes with the wheel, on this event.
  test("is said once, however it closes", () => {
    const { eventBus, menu, closes } = makeMenu();
    menu.hideRadialMenu();
    expect(closes).toHaveLength(0);

    menu.showRadialMenu(500, 400);
    eventBus.emit(new CloseViewEvent());
    menu.hideRadialMenu();
    expect(closes).toHaveLength(1);
  });

  test("comes before the order runs, so what it opens stays open", () => {
    const seen: string[] = [];
    const { eventBus, menu } = openMenu(
      model([item("info", { run: () => seen.push("run") })]),
    );
    eventBus.on(CloseRadialMenuEvent, () => seen.push("closed"));
    tap(button("info"));
    expect(seen).toEqual(["closed", "run"]);
    expect(menu.isMenuVisible()).toBe(false);
  });

  test("fades out, then leaves the screen; at once with reduced motion", () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
    const settings = new UserSettings();
    try {
      const { menu, overlay } = openMenu();
      menu.hideRadialMenu();
      expect(overlay.style.display).toBe("block");
      vi.advanceTimersByTime(1000);
      expect(overlay.style.display).toBe("none");

      settings.setReduceMotion(true);
      applyReducedMotion(settings);
      menu.showRadialMenu(500, 400);
      expect(overlay.querySelector(".sov-wheel.is-still")).not.toBeNull();
      menu.hideRadialMenu();
      expect(overlay.style.display).toBe("none");
    } finally {
      settings.setReduceMotion(null);
      applyReducedMotion(settings);
    }
  });

  test("a wheel on its way out takes no more orders", () => {
    const run = vi.fn();
    const { menu } = openMenu(model([item("peace", { run })]));
    menu.hideRadialMenu();
    tap(button("peace"));
    expect(run).not.toHaveBeenCalled();
  });

  test("leaving the game removes it and its listeners", () => {
    const { overlay, eventBus } = openMenu();
    const off = vi.spyOn(eventBus, "off");
    const removed = vi.spyOn(window, "removeEventListener");
    document.dispatchEvent(new CustomEvent("leave-lobby"));
    expect(overlay.isConnected).toBe(false);
    expect(off).toHaveBeenCalledWith(CloseViewEvent, expect.any(Function));
    expect(removed).toHaveBeenCalledWith("resize", expect.any(Function));
    removed.mockRestore();
  });
});

describe("the ring behind an item", () => {
  const withRing = (run = vi.fn()) =>
    model([
      item("build", { ring: () => [item("city", { run }), item("farm")] }),
      item("locked", { off: "no", ring: () => [item("x")] }),
      item("empty", { ring: () => [] }),
    ]);

  test("opens only when there is one", () => {
    const { menu } = openMenu(withRing());
    for (const id of ["locked", "empty", "nothing"]) {
      expect(menu.openSubMenu(id)).toBe(false);
    }
    expect(menu.openRing()).toBeNull();
    expect(menu.openSubMenu("build")).toBe(true);
    expect(menu.openRing()).toBe("build");
    expect(ids()).toEqual(["city", "farm"]);
  });

  test("the middle takes back to the first ring", () => {
    const { menu } = openMenu(withRing());
    tap(button("build"), { clientX: 50, clientY: 50 });
    expect(ids()).toEqual(["city", "farm"]);
    tap(button("back"), { clientX: 300, clientY: 300 });
    expect(menu.openRing()).toBeNull();
    expect(ids()).toEqual(["build", "locked", "empty"]);
    expect(button("centre")).not.toBeNull();
  });

  // The ring opens under the pointer: the second click of a double click on
  // "build" lands on one of its items.
  test("drops the second click of a double click, not a later one", () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const run = vi.fn();
    openMenu(withRing(run));
    tap(button("build"), { clientX: 50, clientY: 50 });
    tap(button("city"), { clientX: 52, clientY: 49 });
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(600);
    tap(button("city"), { clientX: 50, clientY: 50 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("takes a click elsewhere right away", () => {
    const run = vi.fn();
    openMenu(withRing(run));
    tap(button("build"), { clientX: 50, clientY: 50 });
    tap(button("city"), { clientX: 150, clientY: 50 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  test("closes by itself when what it held is no longer possible", () => {
    const { menu } = openMenu(withRing());
    menu.openSubMenu("build");
    menu.setModel(model([item("build", { off: "lost" }), item("info")]));
    expect(menu.openRing()).toBeNull();
    expect(ids()).toEqual(["build", "info"]);
  });
});

describe("what it says", () => {
  test("the main order at rest, then the item under the cursor", () => {
    openMenu(
      model(
        [item("boat", { title: "Land here", detail: "200 soldiers" })],
        item("attack", { title: "Attack here" }),
      ),
    );
    expect(caption()).toBe("Attack here");
    point("boat");
    expect(caption()).toBe("Land here200 soldiers");
    button("boat").dispatchEvent(new PointerEvent("pointerleave"));
    expect(caption()).toBe("Attack here");
  });

  test("why an item is off, and the button that puts it right", () => {
    const run = vi.fn();
    const fix = vi.fn();
    const { menu } = openMenu(
      model([
        item("air", {
          off: "No airport.",
          detail: "never shown",
          fix: { label: "Buy one", run: fix },
          run,
        }),
      ]),
    );
    point("air");
    expect(caption()).toBe("about airNo airport.");
    expect(button("air").classList.contains("is-off")).toBe(true);

    tap(button("air"));
    expect(run).not.toHaveBeenCalled();
    expect(menu.isMenuVisible()).toBe(true);
    const buy = document.querySelector<HTMLElement>(".sov-wheel-fix")!;
    expect(buy.textContent).toBe("Buy one");
    tap(buy);
    expect(fix).toHaveBeenCalledTimes(1);
    expect(menu.isMenuVisible()).toBe(false);
  });

  test("a new reading of the game keeps the buttons in place", () => {
    const { menu } = openMenu(model([item("peace", { note: "28 s" })]));
    const before = button("peace");
    point("peace");
    menu.setModel(
      model([item("peace", { note: "27 s", title: "Offer again" })]),
    );
    expect(button("peace")).toBe(before);
    expect(before.textContent).toContain("27 s");
    expect(caption()).toBe("Offer again");
    // Not the same items any more: dealt anew.
    menu.setModel(model([item("peace"), item("info")]));
    expect(button("peace")).not.toBe(before);
  });

  test("an order that can be repeated leaves the wheel open", () => {
    const run = vi.fn();
    const { menu } = openMenu(model([item("upgrade", { stay: true, run })]));
    tap(button("upgrade"));
    tap(button("upgrade"));
    expect(run).toHaveBeenCalledTimes(2);
    expect(menu.isMenuVisible()).toBe(true);
  });
});

describe("where it stands", () => {
  const wheel = () => document.querySelector<HTMLElement>(".sov-wheel")!;

  test("on the click, or pushed in from the edge and tied to it", () => {
    const { menu } = makeMenu();
    vi.stubGlobal("innerWidth", 1280);
    vi.stubGlobal("innerHeight", 800);
    try {
      menu.showRadialMenu(600, 400);
      expect([wheel().style.left, wheel().style.top]).toEqual([
        "600px",
        "400px",
      ]);
      expect(wheel().classList.contains("is-tied")).toBe(false);
      menu.hideRadialMenu();
      (menu as any).lastHideTime = -Infinity;

      menu.showRadialMenu(4, 4);
      expect(parseFloat(wheel().style.left)).toBeGreaterThan(140);
      expect(parseFloat(wheel().style.top)).toBeGreaterThan(200);
      expect(wheel().classList.contains("is-tied")).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("no two items touch, square as they are, nor the middle", () => {
    for (let count = 1; count <= 14; count++) {
      const { size, radius, angles } = ringLayout(count);
      expect(angles).toHaveLength(count);
      const at = angles.map((a) => [
        Math.cos((a * Math.PI) / 180) * radius,
        Math.sin((a * Math.PI) / 180) * radius,
      ]);
      at.forEach(([x, y], i) => {
        for (const [x2, y2] of at.slice(i + 1)) {
          const apart = Math.max(Math.abs(x - x2), Math.abs(y - y2));
          expect(apart, `${count} items`).toBeGreaterThanOrEqual(size + 5);
        }
      });
      // 46 px: half of the middle button.
      expect(radius - size / 2).toBeGreaterThan(46);
      // A 1280 x 720 window holds the widest ring.
      expect(radius + size / 2).toBeLessThan(270);
    }
  });
});
