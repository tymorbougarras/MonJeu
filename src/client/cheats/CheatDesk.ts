/**
 * What the solo test panel knows and does, without its looks: the switches
 * that are on, the orders sent to the engine and what came of them. The
 * panel's tabs (cheats/ui) and its tools on the map (CheatTools) both work
 * through it.
 */

import type {
  CheatOrder,
  CheatPower,
  CheatRefusal,
  CheatRules,
  CheatWho,
} from "@sovnation/engine-api/Cheats";
import {
  type Difficulty,
  type PlayerID,
  PlayerType,
  UnitType,
} from "@sovnation/engine-api/game/GameTypes";
import { GameUpdateType } from "@sovnation/engine-api/game/GameUpdates";
import type { ClientID, GameStartInfo } from "@sovnation/engine-api/Schemas";
import { renderNumber, renderTroops } from "@sovnation/engine-lib/Format";
import type { EventBus } from "@sovnation/shared/EventBus";
import { countryOfFlag } from "@sovnation/shared/SovCountry";
import { takeGameSave } from "../GameSave";
import { ReplaySpeedChangeEvent, StepTurnsEvent } from "../InputHandler";
import type { MapRenderer } from "../render/gl";
import { playCue } from "../sound/CuePlayer";
import { nationOfFlag } from "../sovnation/NationNames";
import type { TransformHandler } from "../TransformHandler";
import {
  PauseGameIntentEvent,
  SendCheatIntentEvent,
  SendCheatOrderEvent,
} from "../Transport";
import type { UIState } from "../UIState";
import {
  defaultReplaySpeedMultiplier,
  ReplaySpeedMultiplier,
} from "../utilities/ReplaySpeedMultiplier";
import { translateText } from "../Utils";
import type { GameView, PlayerView, UnitView } from "../view";
import { CheatEyes } from "./CheatEyes";
import { type CheatArrival, restartFrom } from "./CheatRestart";

/** The map on the curtain is out of focus: it needn't be large (pixels). */
const SCENE_WIDTH = 640;

/** What the panel works on: the running game and its screen. */
export interface CheatPlace {
  game: GameView;
  eventBus: EventBus;
  camera: TransformHandler;
  ui: UIState;
  view: MapRenderer;
  /** The automatic save this game writes. */
  autosaveID: string;
  /** What another engine needs to play this game on. */
  start: GameStartInfo;
  clientID: ClientID;
}

export type NoteTone = "good" | "bad" | "info";

/** What the panel's status line says. */
export interface CheatNote {
  text: string;
  tone: NoteTone;
  /** Another one each time, so that the same words show again. */
  key: number;
}

/** A switch that is on, as the panel's head lists it. */
export interface ActiveCheat {
  id: string;
  text: string;
  off: () => void;
}

/** An order sent, until the engine answers. */
interface Waiting {
  kind: CheatOrder["do"];
  done: string | null;
  settle: (refusal: CheatRefusal | null) => void;
}

export class CheatDesk {
  private rules: CheatRules;
  private speed: number = defaultReplaySpeedMultiplier;
  private noted: CheatNote | null = null;
  private notes = 0;
  private waiting: Waiting[] = [];
  private readonly watchers = new Set<() => void>();
  private readonly tickers = new Set<() => void>();
  /** Something keeps the game from being touched: a jump, a restart. */
  private leaving = false;
  private stopped: boolean;

  constructor(readonly place: CheatPlace) {
    this.rules = { ...place.game.config().cheats() };
    this.stopped = place.game.isPaused();
    place.eventBus.on(ReplaySpeedChangeEvent, this.onSpeed);
  }

  dispose(): void {
    this.eyes.dispose();
    this.place.eventBus.off(ReplaySpeedChangeEvent, this.onSpeed);
    this.watchers.clear();
    this.tickers.clear();
    this.waiting = [];
  }

  // ------------------------------------------------------------- listeners

  /** Called whenever something the panel shows has changed. */
  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }

  /** Called at every tick of the game. */
  onTick(fn: () => void): () => void {
    this.tickers.add(fn);
    return () => this.tickers.delete(fn);
  }

  changed(): void {
    for (const fn of this.watchers) fn();
  }

  tick(): void {
    const updates = this.place.game.updatesSinceLastTick();
    const pause = (updates?.[GameUpdateType.GamePaused] ?? []).slice(-1)[0];
    if (pause !== undefined && pause.paused !== this.stopped) {
      this.stopped = pause.paused;
      this.changed();
    }
    const answers = updates?.[GameUpdateType.Cheat] ?? [];
    for (const { order, refusal } of answers) {
      const i = this.waiting.findIndex((w) => w.kind === order);
      if (i < 0) continue;
      const [w] = this.waiting.splice(i, 1);
      if (refusal !== null) {
        this.say(refusalOf(refusal), "bad");
        playCue("ui/refuse");
      } else if (w.done !== null) this.say(w.done, "good");
      w.settle(refusal);
    }
    for (const fn of this.tickers) fn();
  }

  // ----------------------------------------------------------------- words

  get note(): CheatNote | null {
    return this.noted;
  }

  say(text: string, tone: NoteTone = "info"): void {
    this.noted = { text, tone, key: ++this.notes };
    this.changed();
  }

  // ------------------------------------------------------------------- eyes

  readonly eyes = new CheatEyes(this);

  /** Whether that unit shows on the map now (UnitPass has the same rule). */
  sees(unit: UnitView): boolean {
    if (unit.targetable()) return true;
    if (unit.type() === UnitType.Bomber) return false;
    if (unit.type() !== UnitType.Submarine) return true;
    const me = this.me();
    return (
      this.eyes.has("submarines") ||
      me === null ||
      unit.owner() === me ||
      me.isFriendly(unit.owner())
    );
  }

  // ---------------------------------------------------------------- orders

  get game(): GameView {
    return this.place.game;
  }

  me(): PlayerView | null {
    return this.place.game.myPlayer();
  }

  player(id: PlayerID | null): PlayerView | null {
    return id !== null && this.game.hasPlayer(id) ? this.game.player(id) : null;
  }

  /** Every country and tribe still on the map, the biggest first. */
  countries(): PlayerView[] {
    return this.game
      .playerViews()
      .filter((p) => p.isAlive())
      .sort((a, b) => b.numTilesOwned() - a.numTilesOwned());
  }

  /**
   * Sends an order. `done` is said once the engine has carried it out; what
   * it refuses is said in every case. Resolves with the refusal, or null.
   */
  order(order: CheatOrder, done: string | null): Promise<CheatRefusal | null> {
    if (makesWar(order)) this.endTruce();
    return new Promise((settle) => {
      this.waiting.push({ kind: order.do, done, settle });
      this.place.eventBus.emit(new SendCheatOrderEvent(order));
    });
  }

  // -------------------------------------------------------------- switches

  get cheats(): Readonly<CheatRules> {
    return this.rules;
  }

  /** Under the truce that opens a game, an order to attack would do nothing. */
  endTruce(): void {
    if (!this.game.isSpawnImmunityActive()) return;
    this.setRules({ ...this.rules, noTruce: true });
  }

  /** The new switches, on both copies of the rules: here and the engine. */
  setRules(next: CheatRules, done: string | null = null): void {
    const { game } = this.place;
    if (next.aggro === "everyone" && game.isSpawnImmunityActive()) {
      next = { ...next, noTruce: true };
    }
    this.rules = tidy(next);
    const none = Object.keys(this.rules).length === 0;
    game.config().setCheats(none ? undefined : this.rules);
    void this.order({ do: "rules", rules: this.rules }, done);
    this.changed();
  }

  setPower(power: CheatPower, who: CheatWho | null): void {
    this.setRules(
      { ...this.rules, [power]: who ?? undefined },
      translateText(who === null ? "cheat_panel.switched_off" : POWER_ON[who], {
        name: translateText(`cheat_panel.power.${power}`),
      }),
    );
  }

  isFrozen(id: PlayerID): boolean {
    const f = this.rules.frozen;
    return f === "all" || (f?.includes(id) ?? false);
  }

  /** Everyone, one country more or less, or nobody (null). */
  setFrozen(frozen: "all" | PlayerID[] | null): void {
    this.setRules(
      { ...this.rules, frozen: frozen ?? undefined },
      translateText(
        frozen === "all"
          ? "cheat_panel.frozen_all"
          : frozen === null || frozen.length === 0
            ? "cheat_panel.frozen_none"
            : "cheat_panel.frozen_some",
        { count: frozen === null ? 0 : frozen.length },
      ),
    );
  }

  toggleFrozen(id: PlayerID): void {
    const f = this.rules.frozen;
    if (f === "all") {
      // Out of the ice, alone: the others stay in it.
      const others = this.countries()
        .filter((p) => p.type() !== PlayerType.Human && p.id() !== id)
        .map((p) => p.id());
      this.setFrozen(others);
      return;
    }
    const now = f ?? [];
    this.setFrozen(
      now.includes(id) ? now.filter((p) => p !== id) : [...now, id],
    );
  }

  /** What is on, for the panel's head: a click there switches it off. */
  active(): ActiveCheat[] {
    const r = this.rules;
    const on: ActiveCheat[] = [];
    const off = (gone: Partial<Record<keyof CheatRules, undefined>>) => () =>
      this.setRules({ ...this.rules, ...gone });
    for (const power of POWERS) {
      const who = r[power];
      if (who === undefined) continue;
      on.push({
        id: power,
        text: translateText(`cheat_panel.power.${power}`),
        off: () => this.setPower(power, null),
      });
    }
    const flag = (id: keyof CheatRules, key: string) =>
      on.push({ id, text: translateText(key), off: off({ [id]: undefined }) });
    if (r.lawless) flag("lawless", "cheat_panel.lawless");
    if (r.noTruce) flag("noTruce", "cheat_panel.no_truce");
    if (r.autoplay) flag("autoplay", "cheat_panel.autoplay");
    if (r.frozen === "all") flag("frozen", "cheat_panel.chip.frozen_all");
    else if ((r.frozen?.length ?? 0) > 0) {
      on.push({
        id: "frozen",
        text: translateText("cheat_panel.chip.frozen", {
          count: r.frozen!.length,
        }),
        off: off({ frozen: undefined }),
      });
    }
    if (r.aggro === "nobody") flag("aggro", "cheat_panel.aggro.nobody");
    if (r.aggro === "everyone") flag("aggro", "cheat_panel.aggro.everyone");
    if (r.finaleMinute !== undefined) {
      flag("finaleMinute", "cheat_panel.chip.finale");
    }
    return on;
  }

  /** Everything as in a normal game, the first panel's switches included. */
  reset(): void {
    this.rules = {};
    const config = this.game.config();
    config.setCheats(undefined);
    config.clearSoloCheats();
    void this.order(
      { do: "rules", rules: {}, reset: true },
      translateText("cheat_panel.back_to_normal"),
    );
    this.changed();
  }

  // --------------------------------------------------------- gold and troops

  giveGold(p: PlayerView, amount: number, exact = false): void {
    void this.order(
      { do: "gold", player: p.id(), amount, ...(exact ? { exact } : {}) },
      translateText(exact ? "cheat_panel.gold_set" : "cheat_panel.gold_given", {
        name: p.displayName(),
        amount: renderNumber(amount),
      }),
    );
    playCue("state/gold");
  }

  /** Always sent as an exact number: the two copies of the rules agree. */
  setTroops(p: PlayerView, troops: number): void {
    const config = this.game.config();
    if (troops > config.maxTroops(p)) {
      config.raiseCheatCap(p, troops);
      this.rules = { ...(config.cheats() ?? this.rules) };
    }
    void this.order(
      { do: "troops", player: p.id(), amount: troops, exact: true },
      translateText("cheat_panel.troops_set", {
        name: p.displayName(),
        amount: renderTroops(troops),
      }),
    );
    this.changed();
  }

  setDifficulty(difficulty: Difficulty): void {
    this.game.config().setDifficulty(difficulty);
    void this.order(
      { do: "difficulty", difficulty },
      translateText("cheat_panel.difficulty_set", {
        name: translateText(`difficulty.${difficulty.toLowerCase()}`),
      }),
    );
    this.changed();
  }

  /** One of the four cheats of the first panel, kept for the test scripts. */
  legacy(cheat: "gold" | "troops" | "unlock" | "instant"): void {
    this.place.eventBus.emit(new SendCheatIntentEvent(cheat));
  }

  // ------------------------------------------------------------------- time

  get pace(): number {
    return this.speed;
  }

  setPace(speed: ReplaySpeedMultiplier): void {
    this.place.eventBus.emit(new ReplaySpeedChangeEvent(speed));
  }

  private onSpeed = (e: ReplaySpeedChangeEvent): void => {
    this.speed = e.replaySpeedMultiplier;
    this.changed();
  };

  get paused(): boolean {
    // Not GameView.isPaused(): the ticks a step or an order lives through
    // during a pause would each say that it is over.
    return this.stopped;
  }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.place.eventBus.emit(new PauseGameIntentEvent(paused));
  }

  /** Lets a paused game live `turns` ticks (pauses it first). */
  step(turns: number): void {
    if (!this.paused) this.setPaused(true);
    this.place.eventBus.emit(new StepTurnsEvent(turns));
  }

  // ---------------------------------------------------------------- restart

  get busy(): boolean {
    return this.leaving;
  }

  cameraNow(): { x: number; y: number; scale: number } {
    const { camera } = this.place;
    const c = camera.screenCenter();
    return { x: c.screenX, y: c.screenY, scale: camera.scale };
  }

  /** The game as it stands. */
  async snapshot(): Promise<Uint8Array> {
    return (await takeGameSave(this.game)).snapshot;
  }

  private async sceneNow(): Promise<string | null> {
    const picture = await this.place.view.takePicture(SCENE_WIDTH);
    return picture?.toDataURL("image/jpeg", 0.75) ?? null;
  }

  /** Goes on from `snapshot`: the page loads again behind a curtain. */
  async restart(
    snapshot: Uint8Array,
    arrival: Pick<CheatArrival, "curtain" | "welcome"> & Partial<CheatArrival>,
    /** What the curtain shows: the place gone to, else the map as it is. */
    scene: string | null = null,
  ): Promise<void> {
    if (this.leaving) return;
    this.leaving = true;
    try {
      const next: CheatArrival = {
        camera: this.cameraNow(),
        speed: this.speed,
        paused: this.paused,
        tab: null,
        autosaveID: this.place.autosaveID,
        eyes: this.eyes.list(),
        ...arrival,
      };
      await restartFrom(snapshot, next, scene ?? (await this.sceneNow()));
    } catch (err) {
      console.error("The test panel could not restart the game", err);
      this.leaving = false;
      this.say(translateText("cheat_panel.restart_failed"), "bad");
    }
  }

  /** Moves the person into another country: a nation takes theirs. */
  async playAs(p: PlayerView): Promise<void> {
    if (this.leaving) return;
    const name = p.displayName();
    const wasPaused = this.paused;
    const refusal = await this.order(
      { do: "play_as", player: p.id(), leaves: this.ownNation() },
      null,
    );
    if (refusal !== null) return;
    await this.restart(await this.snapshot(), {
      curtain: translateText("cheat_panel.curtain.play_as", { name }),
      welcome: translateText("cheat_panel.now_playing", { name }),
      camera: null,
      paused: wasPaused,
      tab: "me",
    });
  }

  /** The nation the person's flag stands for, when no other country is it. */
  private ownNation(): { name: string; flag: string } | undefined {
    const { game } = this.place;
    const me = this.me();
    const flag = countryOfFlag(me?.cosmetics.flag);
    if (flag === undefined) return undefined;
    const nation = nationOfFlag(flag);
    const taken = game
      .playerViews()
      .some((p) => p !== me && countryOfFlag(p.cosmetics.flag) === flag);
    return nation === null || taken ? undefined : { name: nation.name, flag };
  }

  /** Brings the person's country back, at `tile` or where it began. */
  async revive(tile?: number): Promise<void> {
    const me = this.me();
    if (me === null || this.leaving) return;
    const refusal = await this.order(
      {
        do: "revive",
        player: me.id(),
        ...(tile === undefined ? {} : { tile }),
      },
      null,
    );
    if (refusal !== null) return;
    // The end of the game is on screen: only a fresh start takes it down.
    await this.restart(await this.snapshot(), {
      curtain: translateText("cheat_panel.curtain.revive"),
      welcome: translateText("cheat_panel.revived"),
      camera: null,
      paused: false,
      tab: "me",
    });
  }
}

const POWERS: readonly CheatPower[] = [
  "gold",
  "troops",
  "unlock",
  "instant",
  "ready",
  "invincible",
];

const POWER_ON: Record<CheatWho, string> = {
  me: "cheat_panel.switched_on.me",
  nations: "cheat_panel.switched_on.nations",
  all: "cheat_panel.switched_on.all",
};

export function refusalOf(refusal: CheatRefusal): string {
  return translateText(`cheat_panel.refusal.${refusal}`);
}

/** Without what is off: an empty set of rules is a normal game. */
export function tidy(rules: CheatRules): CheatRules {
  return Object.fromEntries(
    Object.entries(rules).filter(
      ([, v]) =>
        v !== undefined && v !== false && !(Array.isArray(v) && v.length === 0),
    ),
  ) as CheatRules;
}

function makesWar(order: CheatOrder): boolean {
  return (
    order.do === "attack" ||
    (order.do === "pact" && order.pact === "war") ||
    (order.do === "crowd" && order.crowd !== "ships")
  );
}
