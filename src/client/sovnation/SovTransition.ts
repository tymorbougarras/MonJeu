/**
 * SovNation's page transition: whenever the shown page changes (Navigation
 * dispatches "showPage"), a pixel curtain covers the screen and dissolves
 * frame by frame in an Art deco diamond, from the centre outwards, with a
 * champagne edge on the front of the wipe. Ten frames, about 400 ms.
 * Reduce motion turns it off.
 */

const CELL = 24; // CSS px per curtain cell.
const FRAMES = 10;
const FRAME_MS = 40;
// 4×4 Bayer matrix, so the dissolve has a pixel dither rather than a line.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

let canvas: HTMLCanvasElement | null = null;
let timer: number | undefined;
let lastPage: string | null = null;

function reducedMotion(): boolean {
  return (
    document.documentElement.classList.contains("reduce-motion") ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === true
  );
}

function ensureCanvas(): HTMLCanvasElement {
  if (canvas) return canvas;
  canvas = document.createElement("canvas");
  canvas.id = "sov-transition";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "fixed",
    inset: "0",
    width: "100vw",
    height: "100vh",
    zIndex: "9999",
    pointerEvents: "none",
    imageRendering: "pixelated",
    display: "none",
  });
  document.body.appendChild(canvas);
  return canvas;
}

function play() {
  if (reducedMotion() || document.body.classList.contains("in-game")) return;
  const c = ensureCanvas();
  const cols = Math.ceil(window.innerWidth / CELL);
  const rows = Math.ceil(window.innerHeight / CELL);
  c.width = cols;
  c.height = rows;
  const ctx = c.getContext("2d");
  if (!ctx) return;
  c.style.display = "block";
  const cx = (cols - 1) / 2;
  const cy = (rows - 1) / 2;
  const maxD = cx + cy + 1;
  // Each cell's reveal time, 0..1: diamond distance plus dither.
  const at = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const d = (Math.abs(x - cx) + Math.abs(y - cy)) / maxD;
      const b = BAYER[(y % 4) * 4 + (x % 4)] / 16;
      at[y * cols + x] = d * 0.8 + b * 0.2;
    }
  }
  let frame = 0;
  window.clearInterval(timer);
  const draw = () => {
    const t = frame / FRAMES;
    ctx.clearRect(0, 0, cols, rows);
    for (let i = 0; i < at.length; i++) {
      if (at[i] < t) continue;
      const x = i % cols;
      const y = (i / cols) | 0;
      const edge = at[i] - t < 0.08;
      ctx.fillStyle = edge
        ? "#f1dca6"
        : (x + y) % 2 === 0
          ? "#1c1424"
          : "#2a0d22";
      ctx.fillRect(x, y, 1, 1);
    }
    frame++;
    if (frame > FRAMES) {
      window.clearInterval(timer);
      c.style.display = "none";
    }
  };
  draw();
  timer = window.setInterval(draw, FRAME_MS);
}

export function startSovTransitions() {
  window.addEventListener("showPage", (e) => {
    const page = (e as CustomEvent<string>).detail;
    if (lastPage !== null && page !== lastPage) play();
    lastPage = page;
  });
  // Joining and leaving a game get the curtain too.
  document.addEventListener("join-lobby", () => play());
}
