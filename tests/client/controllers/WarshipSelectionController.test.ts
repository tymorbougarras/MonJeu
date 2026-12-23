import { EventBus } from "@sovnation/shared/EventBus";
import { WarshipSelectionController } from "../../../src/client/controllers/WarshipSelectionController";
import {
  MouseUpEvent,
  SeaClickEvent,
  UnitSelectionEvent,
} from "../../../src/client/InputHandler";
import { MoveWarshipIntentEvent } from "../../../src/client/Transport";
import { armOrder, UIState } from "../../../src/client/UIState";

describe("WarshipSelectionController", () => {
  let game: any;
  let eventBus: any;
  let transformHandler: any;
  let view: any;

  beforeEach(() => {
    game = {
      width: () => 100,
      height: () => 100,
      config: () => ({
        theme: () => ({
          territoryColor: () => ({
            lighten: () => ({ alpha: () => ({ toRgbString: () => "#fff" }) }),
          }),
        }),
      }),
      x: () => 10,
      y: () => 10,
      unitInfo: () => ({ maxHealth: 10, constructionDuration: 5 }),
      myPlayer: () => ({ id: () => 1 }),
      ticks: () => 1,
      updatesSinceLastTick: () => undefined,
    };
    eventBus = { on: vi.fn() };
    transformHandler = {};
    view = { setSelectedUnits: vi.fn() };
  });

  it("tracks the selected unit on single-unit selection (rendering is WebGL)", () => {
    const ui = new WarshipSelectionController(
      game,
      eventBus,
      transformHandler,
      view,
    );
    const unit = {
      id: () => 1,
      type: () => "Warship",
      isActive: () => true,
      tile: () => ({}),
      owner: () => ({}),
    };
    const event = { isSelected: true, unit };
    ui["onUnitSelection"](event as UnitSelectionEvent);
    // selectedUnit is held for game-logic callers (the click handlers). The
    // visual selection box is drawn by WebGL SelectionBoxPass — wired from
    // ClientGameRunner via view.setSelectedUnits([unit.id()]).
    expect(ui["selectedUnit"]).toBe(unit);
  });

  it("clears selection on deselect", () => {
    const ui = new WarshipSelectionController(
      game,
      eventBus,
      transformHandler,
      view,
    );
    const unit = {
      id: () => 1,
      type: () => "Warship",
      isActive: () => true,
      tile: () => ({}),
      owner: () => ({}),
    };
    ui["onUnitSelection"]({ isSelected: true, unit } as UnitSelectionEvent);
    ui["onUnitSelection"]({
      isSelected: false,
      unit: null,
    } as unknown as UnitSelectionEvent);
    expect(ui["selectedUnit"]).toBeNull();
  });

  it("tracks multi-selection list", () => {
    const ui = new WarshipSelectionController(
      game,
      eventBus,
      transformHandler,
      view,
    );
    const units = [
      { id: () => 1, isActive: () => true },
      { id: () => 2, isActive: () => true },
    ];
    ui["onUnitSelection"]({
      isSelected: true,
      unit: null,
      units,
    } as unknown as UnitSelectionEvent);
    expect(ui["multiSelectedWarships"]).toEqual(units);
    expect(ui["selectedUnit"]).toBeNull();
  });

  describe("SovNation: with something else going on", () => {
    const me = { id: () => 1 };
    const ship = (id: number, alive = () => true) => ({
      id: () => id,
      isActive: alive,
      tile: () => 5,
      owner: () => me,
    });

    function atSea(ui: Partial<UIState>, ships = [ship(7)]) {
      const bus = new EventBus();
      const moves: MoveWarshipIntentEvent[] = [];
      const selections: UnitSelectionEvent[] = [];
      const controller = new WarshipSelectionController(
        {
          ...game,
          myPlayer: () => me,
          isValidCoord: () => true,
          isWater: () => true,
          ref: () => 5,
          units: () => ships,
          manhattanDist: () => 0,
        },
        bus,
        {
          onGlobe: () => false,
          screenToWorldCoordinates: () => ({ x: 1, y: 1 }),
        } as any,
        view,
        ui as UIState,
      );
      controller.init();
      bus.on(MoveWarshipIntentEvent, (e) => moves.push(e));
      bus.on(UnitSelectionEvent, (e) => selections.push(e));
      const click = () => bus.emit(new MouseUpEvent(1, 1));
      return { bus, controller, moves, selections, click };
    }

    it("leaves ships alone when the click places a unit or an order", () => {
      const ui = { ghostStructure: null } as UIState;
      const { bus, moves, selections, click } = atSea(ui);
      ui.ghostStructure = "Atom Bomb" as UIState["ghostStructure"];
      click();
      ui.ghostStructure = null;
      armOrder(ui, "fleet");
      click();
      expect(selections).toHaveLength(0);

      // A ship already selected doesn't sail into the blast either.
      bus.emit(new UnitSelectionEvent(ship(7) as any, true));
      click();
      expect(moves).toHaveLength(0);
      armOrder(ui, null);
      click();
      expect(moves.map((m) => m.unitIds)).toEqual([[7]]);
    });

    it("hands over a click on the water that no ship has a use for", () => {
      const seaClicks = (ships?: ReturnType<typeof ship>[]) => {
        const { bus, click } = atSea({ ghostStructure: null }, ships);
        const tiles: number[] = [];
        bus.on(SeaClickEvent, (e) => tiles.push(e.tile));
        click();
        return { bus, click, tiles };
      };
      expect(seaClicks([]).tiles).toEqual([5]);
      // The first click takes the ship, the second one sends it there.
      const { click, tiles } = seaClicks();
      click();
      expect(tiles).toEqual([]);
    });

    it("lets go of the selection when its last ship sinks", () => {
      let alive = true;
      const lost = ship(7, () => alive);
      const { bus, controller, selections } = atSea(
        { ghostStructure: null },
        [],
      );
      bus.emit(new UnitSelectionEvent(lost as any, true));
      controller.tick();
      expect(selections).toHaveLength(1);
      alive = false;
      controller.tick();
      expect(selections).toHaveLength(2);
      expect(selections[1].isSelected).toBe(false);
      controller.tick();
      expect(selections).toHaveLength(2);
    });
  });
});
