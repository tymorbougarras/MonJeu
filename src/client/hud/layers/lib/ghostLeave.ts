import { matchHudZoom } from "../../../HudScale";
import { drawerCue } from "../../../sound/DeskSounds";
import { daLeave } from "../../../sovnation/Da";
import { prefersReducedMotion } from "../../../utilities/ReducedMotion";

function motionReduced(): boolean {
  return (
    document.documentElement.classList.contains("reduce-motion") ||
    prefersReducedMotion()
  );
}

/**
 * A copy of `el` that only looks like it. Its custom elements become plain
 * boxes of the same size and display: attached as they are, they would come
 * to life and draw their content a second time (Lit draws into what it
 * finds), and could listen to the game. What a shadow root held is left out.
 */
function stillCopy(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = [...el.querySelectorAll("*")];
  const to = [...copy.querySelectorAll("*")];
  for (let i = 0; i < from.length && i < to.length; i++) {
    // A film would load a second time, for a copy that lasts a moment.
    if (from[i].matches("iframe, video, audio")) {
      to[i].removeAttribute("src");
      to[i].replaceWith(plainBox(from[i], to[i]));
    } else if (from[i].localName.includes("-"))
      to[i].replaceWith(plainBox(from[i], to[i]));
  }
  return el.localName.includes("-") ? plainBox(el, copy) : copy;
}

function plainBox(original: Element, copy: Element): HTMLElement {
  const look = getComputedStyle(original);
  const box = document.createElement(
    look.display.startsWith("inline") ? "span" : "div",
  );
  for (const a of copy.attributes) box.setAttribute(a.name, a.value);
  box.style.display = look.display;
  box.style.width = look.width;
  box.style.height = look.height;
  // A rule on the element's own tag (an icon's tint) no longer matches.
  box.style.color = look.color;
  box.append(...copy.childNodes);
  return box;
}

/** Whether a list it scrolls in hides most of it: nobody sees it leave. */
function scrolledAway(el: HTMLElement, box: DOMRect): boolean {
  const y = box.top + box.height / 2;
  for (let up = el.parentElement; up && up !== document.body;) {
    if (getComputedStyle(up).overflowY !== "visible") {
      const seen = up.getBoundingClientRect();
      if (y < seen.top || y > seen.bottom) return true;
    }
    up = up.parentElement;
  }
  return false;
}

/**
 * Lets a HUD card that is about to close leave in the art direction's own
 * way (Da.ts: glass that clears, a sheet taken off the desk, a screen
 * switched off) instead of blinking off. A copy of it is drawn where it
 * stood, under <body>, at the same zoom, and leaves; the copy takes no clicks
 * and nothing reads it. The card's own state still changes at once, so
 * nothing waits on the animation. Call it just before the change that removes
 * the card. The copy stands outside the card's component: rules scoped to the
 * component's tag don't reach it.
 */
export function ghostLeave(
  el: Element | null | undefined,
  kind: "panel" | "toast" = "panel",
): void {
  if (!(el instanceof HTMLElement) || !el.isConnected) return;
  // Animations stand still in a page nobody looks at: the copies would pile
  // up there until the player comes back.
  if (document.hidden) return;
  const motion = daLeave(kind);
  if (motion === null || typeof el.animate !== "function") return;
  const box = el.getBoundingClientRect();
  if (box.width < 4 || box.height < 4 || scrolledAway(el, box)) return;
  const ghost = stillCopy(el);
  for (const named of [ghost, ...ghost.querySelectorAll("[id]")]) {
    named.removeAttribute("id");
  }
  ghost.classList.add("sov-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  const zoom = matchHudZoom(ghost, el) || 1;
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${box.left / zoom}px`,
    top: `${box.top / zoom}px`,
    width: `${box.width / zoom}px`,
    height: `${box.height / zoom}px`,
    right: "auto",
    bottom: "auto",
    margin: "0",
    translate: "none",
    transform: "none",
    pointerEvents: "none",
    zIndex: "10050",
  });
  document.body.appendChild(ghost);
  // A copy starts scrolled to the top: put back where a list was scrolled.
  const from = el.querySelectorAll("*");
  const to = ghost.querySelectorAll("*");
  for (let i = 0; i < from.length && i < to.length; i++) {
    if (from[i].scrollTop > 0) to[i].scrollTop = from[i].scrollTop;
  }
  const leave = ghost.animate(motion.keyframes, {
    ...motion.options,
    fill: "forwards",
  });
  leave.finished.catch(() => {}).finally(() => ghost.remove());
}

/** The shade behind a window lifts as the window goes: only its colour, so it
 * costs one flat layer. Call it with ghostLeave, before the change. */
export function veilLeave(el: Element | null | undefined): void {
  if (!(el instanceof HTMLElement) || !el.isConnected) return;
  if (document.hidden) return;
  if (motionReduced() || typeof el.animate !== "function") return;
  const shade = document.createElement("div");
  shade.className = "sov-ghost";
  shade.setAttribute("aria-hidden", "true");
  Object.assign(shade.style, {
    position: "fixed",
    inset: "0",
    zIndex: "10049",
    pointerEvents: "none",
    background: getComputedStyle(el).backgroundColor,
  });
  document.body.appendChild(shade);
  shade
    .animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 180,
      easing: "ease-out",
      fill: "forwards",
    })
    .finished.catch(() => {})
    .finally(() => shade.remove());
}

/** The last fold asked of each panel, so a quick second click wins. */
const folds = new WeakMap<HTMLElement, number>();

/**
 * Folds or unfolds a HUD panel without a jump: what leaves fades out first,
 * the panel glides to its new size, and what arrives fades in. `apply` makes
 * the change (e.g. flips `open`); the panel's first child, its title, stays
 * put. Returns once the change is made, before the glide ends.
 */
export async function smoothFold(
  host: { updateComplete: Promise<unknown> },
  panel: Element | null | undefined,
  opening: boolean,
  apply: () => void,
): Promise<void> {
  drawerCue(opening ? "open" : "close");
  if (
    !(panel instanceof HTMLElement) ||
    document.hidden ||
    motionReduced() ||
    typeof panel.animate !== "function"
  ) {
    apply();
    return;
  }
  const turn = (folds.get(panel) ?? 0) + 1;
  folds.set(panel, turn);
  for (const a of panel.getAnimations({ subtree: true })) a.cancel();
  const zoom = panel.currentCSSZoom || 1;
  let leaving: Animation[] = [];
  if (!opening) {
    leaving = [...panel.children].slice(1).map((child) =>
      child.animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "translateY(-4px)" },
        ],
        {
          duration: 110,
          easing: "cubic-bezier(0.4, 0, 1, 1)",
          fill: "forwards",
        },
      ),
    );
    await Promise.all(leaving.map((a) => a.finished.catch(() => {})));
    // A newer click took over while this one faded out.
    if (folds.get(panel) !== turn) return;
  }
  const before = panel.getBoundingClientRect();
  apply();
  await host.updateComplete;
  // What faded out but belongs to the folded panel too (the first rows of a
  // list) comes back.
  for (const a of leaving) a.cancel();
  const stays = leaving
    .map((a) => (a.effect as KeyframeEffect | null)?.target)
    .filter((el) => el?.isConnected);
  for (const el of stays) {
    el?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 160,
      easing: "ease-out",
    });
  }
  const after = panel.getBoundingClientRect();
  if (
    Math.abs(after.height - before.height) < 2 &&
    Math.abs(after.width - before.width) < 2
  ) {
    return;
  }
  const overflow = panel.style.overflow;
  panel.style.overflow = "hidden";
  const glide = panel.animate(
    [
      {
        height: `${before.height / zoom}px`,
        width: `${before.width / zoom}px`,
      },
      { height: `${after.height / zoom}px`, width: `${after.width / zoom}px` },
    ],
    { duration: 240, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
  );
  if (after.height > before.height) {
    [...panel.children].slice(1).forEach((child, i) =>
      child.animate(
        [
          { opacity: 0, transform: "translateY(-4px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          duration: 200,
          delay: 40 + i * 22,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "backwards",
        },
      ),
    );
  }
  void glide.finished
    .catch(() => {})
    .finally(() => {
      panel.style.overflow = overflow;
    });
}
