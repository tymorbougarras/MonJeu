import { LitElement, html, svg } from "lit";
import { customElement, property } from "lit/decorators.js";

/**
 * SovNation's difficulty emblems, drawn as 16×16 pixel art: an olive branch
 * (peaceful neighbours), a shield, crossed swords, and a crown in flames.
 * Each grid row is 16 characters; every letter is a colour of PALETTE.
 */
const PALETTE: Record<string, string> = {
  k: "#1c1424", // ink outline
  w: "#ffffff",
  c: "#f1dca6", // champagne
  g: "#d7b46a", // gold
  G: "#8f6d2e", // dark gold
  r: "#b3214d", // bordeaux
  R: "#7d0f2f", // deep bordeaux
  m: "#8b3fd9", // mauve
  M: "#b57bff", // light mauve
  l: "#7fb069", // leaf
  L: "#3f7a3a", // dark leaf
  s: "#e4dcef", // steel
  S: "#8d82a3", // dark steel
  o: "#e36414", // flame
  y: "#ffd166", // flame core
};

const ICONS: Record<string, string[]> = {
  Easy: [
    "................",
    "...........kk...",
    "..........kllk..",
    "..........klLk..",
    "...kk....kkLk...",
    "..kllk..kGk.kk..",
    "..kllLkkGk.kllk.",
    "...kLLkGk..klLk.",
    "....kkGk.kkLLk..",
    "..kk.kGkkllkk...",
    ".kllkkGk.kLk....",
    ".kllLGk...k.....",
    "..kLLGk.........",
    "...kGk..........",
    "..kGk...........",
    "..kk............",
  ],
  Medium: [
    "................",
    "..kkkkkkkkkkkk..",
    "..kcMMMMMMMMck..",
    "..kMmmmmmmmmMk..",
    "..kMmmmccmmmMk..",
    "..kMmmmccmmmMk..",
    "..kMmccccccmMk..",
    "..kMmccccccmMk..",
    "..kMmmmccmmmMk..",
    "...kMmmccmmMk...",
    "...kMmmccmmMk...",
    "....kMmmmmMk....",
    ".....kMmmMk.....",
    "......kMMk......",
    ".......kk.......",
    "................",
  ],
  Hard: [
    "................",
    ".kk..........kk.",
    ".kwk........kwk.",
    "..ksk......ksk..",
    "...ksk....ksk...",
    "....ksk..ksk....",
    ".....kskksk.....",
    "......kssk......",
    "......kSSk......",
    ".....kSkkSk.....",
    "..krrkk..kkrrk..",
    "...kRk....kRk...",
    "..kgk......kgk..",
    ".kgk........kgk.",
    ".kk..........kk.",
    "................",
  ],
  Impossible: [
    "................",
    "..o.....o.....o.",
    ".oyo...oyo...oyo",
    ".kyk...kyk...kyk",
    ".kgk...kgk...kgk",
    ".kggk.kgggk.kggk",
    ".kgggkgggggkgggk",
    ".kgcgggggggggcgk",
    ".kgggggrrrgggggk",
    ".kggggrwrRrggggk",
    ".kgggggRRRgggggk",
    ".kcccccccccccccc",
    ".kGGGGGGGGGGGGGk",
    ".kkkkkkkkkkkkkkk",
    "................",
    "................",
  ],
  Unknown: [
    "................",
    ".....kkkkkk.....",
    "....kcccccck....",
    "...kcckkkkcck...",
    "...kkk....kcck..",
    "..........kcck..",
    ".........kcck...",
    "........kcck....",
    ".......kcck.....",
    ".......kcck.....",
    ".......kkkk.....",
    "................",
    ".......kcck.....",
    ".......kcck.....",
    ".......kkkk.....",
    "................",
  ],
};

function pixelIcon(rows: string[]) {
  const rects = [];
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const fill = PALETTE[row[x]];
      if (fill) {
        rects.push(
          svg`<rect x=${x} y=${y} width="1" height="1" fill=${fill}></rect>`,
        );
      }
    }
  }
  return html`<svg
    viewBox="0 0 16 16"
    width="100%"
    height="100%"
    shape-rendering="crispEdges"
    aria-hidden="true"
    xmlns="http://www.w3.org/2000/svg"
  >
    ${rects}
  </svg>`;
}

@customElement("difficulty-display")
export class DifficultyDisplay extends LitElement {
  @property({ type: String }) difficultyKey = "";

  createRenderRoot() {
    return this;
  }

  render() {
    const rows = ICONS[this.difficultyKey] ?? ICONS.Unknown;
    return html`
      <div class="flex justify-center items-center h-12 mt-1 group">
        <div
          class="size-12 transition-transform duration-200 group-hover:-translate-y-[2px]"
        >
          ${pixelIcon(rows)}
        </div>
      </div>
    `;
  }
}
