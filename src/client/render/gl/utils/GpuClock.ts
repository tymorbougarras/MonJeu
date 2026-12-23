/** One frame in this many is timed: asking has a small cost of its own. */
const EVERY = 8;
/** Timed for this many frames after someone last read the figure. */
const KEEP = 600;
const NS_PER_MS = 1e6;

/** The part of EXT_disjoint_timer_query_webgl2 used here. */
interface TimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/**
 * How long the graphics card takes to draw a frame, where the browser tells
 * (Chrome and Edge do, Safari doesn't). Its answer comes some frames later,
 * so one frame is timed at a time, and none unless someone reads the figure.
 */
export class GpuClock {
  private ms: number | null = null;
  private readonly ext: TimerExt | null;
  private query: WebGLQuery | null = null;
  private state: "idle" | "timing" | "waiting" = "idle";
  private frames = 0;
  private left = 0;

  constructor(private readonly gl: WebGL2RenderingContext) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  }

  /** Milliseconds a frame, or null as long as it isn't known. */
  read(): number | null {
    if (this.left <= 0) this.ms = null;
    this.left = KEEP;
    return this.ms;
  }

  /** Before a frame's first command. */
  begin(): void {
    if (this.ext === null || this.left <= 0) return;
    this.left--;
    if (this.state === "waiting") this.look(this.ext);
    if (this.state !== "idle" || this.frames++ % EVERY !== 0) return;
    this.query ??= this.gl.createQuery();
    if (this.query === null) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.query);
    this.state = "timing";
  }

  /** After its last one. */
  end(): void {
    if (this.ext === null || this.state !== "timing") return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.state = "waiting";
  }

  dispose(): void {
    this.gl.deleteQuery(this.query);
    this.query = null;
    this.state = "idle";
  }

  private look(ext: TimerExt): void {
    const { gl, query } = this;
    if (query === null) return;
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    this.state = "idle";
    // The card changed its pace meanwhile: that measure means nothing.
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) return;
    const ms = Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / NS_PER_MS;
    // Some drivers answer nothing at all.
    if (ms > 0) this.ms = this.ms === null ? ms : this.ms * 0.8 + ms * 0.2;
  }
}
