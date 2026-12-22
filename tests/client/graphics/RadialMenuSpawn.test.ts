import { vi } from "vitest";

// Mock BuildMenu to avoid importing lit and other ESM-heavy deps in this unit test
vi.mock("../../../src/client/hud/layers/BuildMenu", () => ({
  BuildMenu: class {},
  flattenedBuildTable: [],
}));

// Mock Utils to avoid touching DOM (document) during tests
vi.mock("../../../src/client/Utils", () => ({
  translateText: (key: string) => key,
  getSvgAspectRatio: async () => 1,
}));
vi.mock("@sovnation/engine-lib/Format", () => ({
  renderNumber: (num: number) => num.toString(),
}));

import { TileRef } from "@sovnation/engine-api/game/GameMap";
import { EventBus } from "@sovnation/shared/EventBus";
import { selectAll } from "d3";
import { RadialMenu } from "../../../src/client/hud/layers/RadialMenu";
import {
  centerButtonElement,
  MenuElementParams,
} from "../../../src/client/hud/layers/RadialMenuElements";

describe("RadialMenu center button - spawn phase", () => {
  it("clicking the center button during the spawn phase spawns on the tile", () => {
    const tile = 42 as TileRef;
    const handleSpawn = vi.fn();
    const handleAttack = vi.fn();
    const closeMenu = vi.fn();

    const params = {
      tile,
      game: { inSpawnPhase: () => true },
      playerActionHandler: { handleSpawn, handleAttack },
      closeMenu,
    } as unknown as MenuElementParams;

    centerButtonElement.action(params);

    expect(handleSpawn).toHaveBeenCalledExactlyOnceWith(tile);
    expect(handleAttack).not.toHaveBeenCalled();
    expect(closeMenu).toHaveBeenCalled();
  });
});

describe("RadialMenu rings and tooltip", () => {
  const leaf = (id: string) => ({
    id,
    name: id,
    icon: "x.svg",
    disabled: () => false,
    tooltipItems: [{ text: `about ${id}`, className: "title" }],
  });
  const root = {
    ...leaf("root"),
    subMenu: () => [
      { ...leaf("build"), subMenu: () => [leaf("city"), leaf("farm")] },
      { ...leaf("locked"), disabled: () => true, subMenu: () => [leaf("x")] },
      { ...leaf("empty"), subMenu: () => [] },
    ],
  };
  const open = () => {
    const menu = new RadialMenu(
      new EventBus(),
      root as any,
      { disabled: () => false, action: () => {} } as any,
    );
    menu.init();
    menu.setParams({ game: { inSpawnPhase: () => false } } as any);
    menu.showRadialMenu(300, 300);
    return menu;
  };
  beforeEach(() => {
    // The canvas mock's DOMMatrix can't parse a CSS transform, which d3 reads
    // to interpolate the menu's scale.
    vi.stubGlobal(
      "DOMMatrix",
      class {
        isIdentity = true;
      },
    );
  });
  afterEach(() => {
    selectAll(".radial-menu-container *").interrupt();
    document.dispatchEvent(new CustomEvent("leave-lobby"));
    vi.unstubAllGlobals();
  });

  it("opens the ring behind an item, only when there is one", () => {
    const menu = open();
    expect(menu.openSubMenu("locked")).toBe(false);
    expect(menu.openSubMenu("empty")).toBe(false);
    expect(menu.openSubMenu("nothing")).toBe(false);
    expect(menu.getCurrentLevel()).toBe(0);
    expect(menu.openSubMenu("build")).toBe(true);
    expect(menu.getCurrentLevel()).toBe(1);
    expect(document.querySelector('path[data-id="farm"]')).not.toBeNull();
  });

  it("puts the tooltip by a pointer that has not moved yet", () => {
    open().openSubMenu("build");
    const tooltip = document.querySelector<HTMLElement>(".radial-tooltip")!;
    tooltip.getBoundingClientRect = () => ({ width: 200, height: 80 }) as any;
    const slice = document.querySelector('path[data-id="farm"]')!;

    slice.dispatchEvent(
      new MouseEvent("mouseover", { clientX: 300, clientY: 320 }),
    );
    expect(tooltip.textContent).toBe("about farm");
    expect([tooltip.style.left, tooltip.style.top]).toEqual(["310px", "330px"]);

    // Near the corner it goes to the other side of the pointer.
    const x = window.innerWidth - 50;
    const y = window.innerHeight - 20;
    slice.dispatchEvent(
      new MouseEvent("mousemove", { clientX: x, clientY: y }),
    );
    expect([tooltip.style.left, tooltip.style.top]).toEqual([
      `${x - 210}px`,
      `${y - 90}px`,
    ]);
  });
});

describe("RadialMenu teardown", () => {
  it("cleans up DOM elements and window resize listener on leave-lobby", () => {
    const bus = new EventBus();
    const offSpy = vi.spyOn(bus, "off");
    const menu = new RadialMenu(bus, { subMenu: () => [] } as any, {} as any);
    menu.init();
    (menu as any).isVisible = true;

    const removeSpy = vi.spyOn(window, "removeEventListener");
    document.dispatchEvent(new CustomEvent("leave-lobby"));

    expect(removeSpy).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(offSpy).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
    );
    expect(document.querySelector(".radial-menu-container")).toBeNull();
  });
});
