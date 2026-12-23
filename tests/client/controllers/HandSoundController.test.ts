import { EventBus } from "@sovnation/shared/EventBus";
import { HandSoundController } from "../../../src/client/controllers/HandSoundController";
import {
  AlternateViewEvent,
  CenterCameraEvent,
  RefreshGraphicsEvent,
  SelectAllWarshipsEvent,
  ToggleCoordinateGridEvent,
  WarshipSelectionBoxCancelEvent,
  WarshipSelectionBoxCompleteEvent,
  WarshipSelectionBoxUpdateEvent,
} from "../../../src/client/InputHandler";
import { installDeskSounds } from "../../../src/client/sound/DeskSounds";
import { GoToPositionEvent } from "../../../src/client/TransformHandler";
import { listenIn } from "../../util/soundStubs";

describe("HandSoundController", () => {
  let heard: ReturnType<typeof listenIn>;
  let eventBus: EventBus;
  let controller: HandSoundController;
  let off: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.advanceTimersByTime(10_000);
    heard = listenIn();
    off = installDeskSounds();
    eventBus = new EventBus();
    controller = new HandSoundController(eventBus);
    controller.init();
  });

  afterEach(() => {
    controller.dispose();
    off();
    heard.stop();
    vi.useRealTimers();
  });

  it("hears the view leave for where the player sends it, not by itself", () => {
    eventBus.emit(new GoToPositionEvent(1, 1));
    expect(heard.cues).toEqual([]);
    window.dispatchEvent(new Event("keydown"));
    eventBus.emit(new CenterCameraEvent());
    eventBus.emit(new GoToPositionEvent(1, 1));
    expect(heard.cues).toEqual(["ui/glide", "ui/glide"]);
  });

  it("hears a frame begin and close, not one that is given up", () => {
    const grows = () =>
      eventBus.emit(new WarshipSelectionBoxUpdateEvent(0, 0, 9, 9));
    grows();
    grows();
    eventBus.emit(new WarshipSelectionBoxCompleteEvent(0, 0, 9, 9));
    expect(heard.cues).toEqual(["ui/grab", "ui/drop"]);
    grows();
    eventBus.emit(new WarshipSelectionBoxCancelEvent());
    expect(heard.cues).toEqual(["ui/grab", "ui/drop", "ui/grab"]);
  });

  it("hears the keys no button stands for, once each", () => {
    // Letting go of the key says it twice.
    for (const on of [false, true, true, false, false]) {
      eventBus.emit(new AlternateViewEvent(on));
    }
    expect(heard.cues).toEqual(["ui/study", "ui/study-off"]);
    heard.cues.length = 0;
    eventBus.emit(new ToggleCoordinateGridEvent(true));
    eventBus.emit(new ToggleCoordinateGridEvent(false));
    eventBus.emit(new SelectAllWarshipsEvent());
    eventBus.emit(new RefreshGraphicsEvent());
    expect(heard.cues).toEqual(["ui/on", "ui/off", "ui/select", "ui/tap"]);
  });
});
