import { EventBus } from "@sovnation/shared/EventBus";
import { GlobeSoundController } from "../../../src/client/controllers/GlobeSoundController";
import { DragEvent } from "../../../src/client/InputHandler";
import {
  ENTER_MS,
  LEAVE_MS,
} from "../../../src/client/render/gl/globe/GlobeMotion";
import { PlaySoundEffectEvent } from "../../../src/client/sound/Sounds";
import {
  GlobeChangeEvent,
  type TransformHandler,
} from "../../../src/client/TransformHandler";
import { listenIn } from "../../util/soundStubs";

describe("GlobeSoundController", () => {
  let bus: EventBus;
  let heard: string[];
  let mixer: ReturnType<typeof listenIn>;
  let onGlobe: boolean;
  let controller: GlobeSoundController;
  const drag = (pixels: number) => {
    bus.emit(new DragEvent(pixels, 0));
    vi.advanceTimersByTime(100);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    mixer = listenIn();
    bus = new EventBus();
    heard = [];
    bus.on(PlaySoundEffectEvent, (e) => heard.push(e.effect));
    onGlobe = false;
    controller = new GlobeSoundController(bus, {
      onGlobe: () => onGlobe,
    } as unknown as TransformHandler);
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    mixer.stop();
    vi.useRealTimers();
  });

  it("hears the map curl up, then a dive, ready for it", () => {
    bus.emit(new GlobeChangeEvent("globe"));
    expect(heard).toEqual(["globe/rise"]);
    expect(mixer.preloaded).toEqual(["globe/dive"]);
    bus.emit(new GlobeChangeEvent("map"));
    expect(heard).toEqual(["globe/rise", "globe/dive"]);
  });

  it("clicks from tooth to tooth as the hand turns it", () => {
    onGlobe = true;
    drag(20);
    expect(heard).toEqual([]);
    drag(30);
    expect(heard).toEqual(["globe/notch"]);
    // However hard it is thrown, one at a time.
    drag(900);
    expect(heard).toHaveLength(2);
  });

  it("says nothing of a flat map that is dragged", () => {
    drag(500);
    expect(heard).toEqual([]);
  });

  it("isn't turned by the hand while it changes", () => {
    onGlobe = true;
    bus.emit(new GlobeChangeEvent("globe"));
    drag(200);
    expect(heard).toEqual(["globe/rise"]);
    vi.advanceTimersByTime(ENTER_MS);
    drag(200);
    expect(heard).toEqual(["globe/rise", "globe/notch"]);
    bus.emit(new GlobeChangeEvent("map"));
    vi.advanceTimersByTime(LEAVE_MS - 200);
    drag(200);
    expect(heard).toHaveLength(3);
  });

  it("is quiet once the game is over", () => {
    controller.dispose();
    bus.emit(new GlobeChangeEvent("globe"));
    expect(heard).toEqual([]);
  });
});
