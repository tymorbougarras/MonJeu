import type { PlayableCategory } from "./AudioMixer";
import { Countdown } from "./Countdown";
import { soloBed, type SynthBus } from "./CuePlayer";
import { bed, bedFile, type BedName, type CueCategory } from "./Sounds";

/**
 * The sounds that last: a place under the cursor, a front, an army on the
 * march. They go round without a seam and only their level moves, so a front
 * grows from a skirmish to a furnace by melting one bed into the next.
 *
 * Straight on Web Audio rather than through Howler, whose fades move by
 * hundredths: on a bed this low, each step would be heard.
 */

/** What Beds needs of the mixer. */
export interface BedHost {
  synth(category: CueCategory): SynthBus | null;
  onChange(listener: (category: PlayableCategory) => void): () => void;
  keepAwake(on: boolean): void;
}

/**
 * Each file goes round for 0.2 s more on both sides (LOOP_PAD in
 * scripts/sovnation/sound/build.py): an mp3 starts a little late, and by how
 * much depends on the browser. Starting halfway in, any window as long as one
 * round is seamless.
 */
const LOOP_FROM_S = 0.1;
/** A silent bed stops after this, and its file is let go after that. */
const STOP_AFTER_MS = 4_000;
const FORGET_AFTER_MS = 30_000;
const SILENT = 0.002;
const QUICK_S = 0.08;
/** The sea, where it stands in for an ambience that isn't there. */
const LENT = 0.7;

interface Running {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode | null;
}

interface State {
  level: number;
  pan: number;
  buffer: AudioBuffer | null;
  loading: boolean;
  /** Not fetched again before this (a file that failed). */
  retryAt: number;
  running: Running | null;
  timer: ReturnType<typeof setTimeout> | null;
}

export class Beds {
  private readonly states = new Map<BedName, State>();
  private stopFollowing: (() => void) | null = null;
  /** What is left of a channel's beds under a great moment. */
  private readonly back = new Map<CueCategory, number>();
  private readonly returning = new Countdown();
  /** The game stands still: nothing in it lasts. */
  private still = false;
  /** Its ambience is heard all the same: its volume is being set. */
  private readonly tasting = new Countdown();
  private lent: BedName | null = null;
  private disposed = false;

  constructor(private readonly host: BedHost) {}

  /** Brings a bed to `level` (0–1, under its channel's). */
  set(name: BedName, level: number, pan = 0): void {
    if (this.disposed) return;
    const wanted = level >= SILENT ? Math.min(1, level) : 0;
    let s = this.states.get(name);
    if (s === undefined) {
      if (wanted === 0) return;
      s = {
        level: 0,
        pan: 0,
        buffer: null,
        loading: false,
        retryAt: 0,
        running: null,
        timer: null,
      };
      this.states.set(name, s);
      this.stopFollowing ??= this.host.onChange((category) =>
        this.follow(category),
      );
    }
    // Asked again and again for the same thing (once a tick): nothing to do.
    if (
      Math.abs(wanted - s.level) < 0.004 &&
      Math.abs(pan - s.pan) < 0.02 &&
      (s.running !== null || wanted === 0)
    ) {
      return;
    }
    s.level = wanted;
    s.pan = pan;
    try {
      this.apply(name, s);
    } catch (err) {
      // No sound is better than no game.
      console.warn(`Beds: failed to play ${name}`, err);
    }
  }

  /** Lowers a channel's beds to `share` for a while: something greater. */
  drawBack(category: CueCategory, share: number, ms: number): void {
    if (this.states.size === 0 || this.disposed) return;
    this.back.set(category, share);
    this.follow(category);
    this.returning.start(ms, () => this.comeBack());
  }

  /** Silent for as long as the game stands still, whatever is asked of them;
   *  then they come back as they were. */
  hold(still: boolean): void {
    if (still === this.still || this.disposed) return;
    this.still = still;
    if (still) this.returning.hold();
    else this.returning.release();
    for (const [name, s] of this.states) this.apply(name, s);
  }

  /** The ambience for a moment, to hear how loud it is: where nothing of it
   *  is heard, the sea will do. */
  taste(ms: number): void {
    if (this.disposed) return;
    if (!this.tasting.runs) {
      const heard = [...this.states].some(
        ([name, s]) => bed(name).channel === "ambience" && s.level >= SILENT,
      );
      if (!heard) {
        this.lent = "amb/sea";
        this.set(this.lent, LENT);
      }
    }
    this.tasting.start(ms, () => {
      if (this.lent !== null) this.set(this.lent, 0);
      this.lent = null;
      this.follow("ambience");
    });
    this.follow("ambience");
  }

  /** Every bed goes back to its own level. */
  comeBack(): void {
    this.returning.cancel();
    const lowered = [...this.back.keys()];
    this.back.clear();
    for (const category of lowered) this.follow(category);
  }

  dispose(): void {
    this.disposed = true;
    this.returning.cancel();
    this.tasting.cancel();
    this.stopFollowing?.();
    this.stopFollowing = null;
    for (const s of this.states.values()) {
      if (s.timer !== null) clearTimeout(s.timer);
      this.stop(s);
    }
    this.states.clear();
  }

  private follow(category: PlayableCategory): void {
    for (const [name, s] of this.states) {
      if (bed(name).channel === category) this.apply(name, s);
    }
  }

  private apply(name: BedName, s: State): void {
    const bus = this.host.synth(bed(name).channel);
    const tasted = this.tasting.runs && bed(name).channel === "ambience";
    const stopped = this.still && !tasted && name !== soloBed();
    const heard = bus !== null && s.level >= SILENT && !stopped;
    if (heard && s.running === null) {
      if (s.buffer === null) {
        void this.load(name, s, bus.ctx);
        return;
      }
      s.running = this.start(name, s.buffer, bus);
      this.host.keepAwake(true);
    }
    if (s.running === null) return;
    const { gain, pan } = s.running;
    const now = gain.context.currentTime;
    const back = this.back.get(bed(name).channel) ?? 1;
    // It draws back at once, and returns slowly.
    const tau = back < 1 || this.still ? QUICK_S : bed(name).follow;
    gain.gain.setTargetAtTime(heard ? s.level * back * bus.gain : 0, now, tau);
    pan?.pan.setTargetAtTime(s.pan, now, tau);
    if (s.timer !== null) clearTimeout(s.timer);
    s.timer = heard ? null : setTimeout(() => this.rest(s), STOP_AFTER_MS);
  }

  private start(name: BedName, buffer: AudioBuffer, bus: SynthBus): Running {
    const { ctx } = bus;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = LOOP_FROM_S;
    source.loopEnd = LOOP_FROM_S + bed(name).round;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const pan =
      typeof ctx.createStereoPanner === "function"
        ? ctx.createStereoPanner()
        : null;
    source.connect(gain);
    if (pan === null) gain.connect(bus.out);
    else gain.connect(pan).connect(bus.out);
    // Anywhere in the round: two places alike don't start alike.
    source.start(0, LOOP_FROM_S + Math.random() * bed(name).round);
    return { source, gain, pan };
  }

  /** Silent for a while: the bed stops, then its file is let go. */
  private rest(s: State): void {
    this.stop(s);
    s.timer = setTimeout(() => {
      s.buffer = null;
      s.timer = null;
    }, FORGET_AFTER_MS);
  }

  private stop(s: State): void {
    const r = s.running;
    if (r === null) return;
    s.running = null;
    r.source.stop();
    r.source.disconnect();
    r.gain.disconnect();
    r.pan?.disconnect();
    for (const other of this.states.values()) if (other.running) return;
    this.host.keepAwake(false);
  }

  private async load(
    name: BedName,
    s: State,
    ctx: AudioContext,
  ): Promise<void> {
    if (s.loading || performance.now() < s.retryAt) return;
    s.loading = true;
    try {
      const res = await fetch(bedFile(name));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      s.buffer = await ctx.decodeAudioData(await res.arrayBuffer());
    } catch (err) {
      s.retryAt = performance.now() + FORGET_AFTER_MS;
      console.warn(`Beds: failed to load ${name}`, err);
    } finally {
      s.loading = false;
    }
    if (!this.disposed && s.buffer !== null) this.apply(name, s);
  }
}
