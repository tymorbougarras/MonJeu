"""SovNation's interface icons, one drawing per art direction.

The controls' icons (close, settings, gold, chat…) come from Phosphor Icons
(MIT, https://phosphoricons.com): one family, drawn on one grid, in several
weights. Each art direction gets the weight that suits it:

  atlas    fill     solid and round, like the system icons of a phone
  dossier  duotone  a pen line with an ink wash, on paper
  crise    bold     a sharp outline, on a dark screen

Glyphs that are only strokes (a cross, a chevron) are "bold" everywhere: in
the other weights Phosphor puts them in a box. The units and buildings keep
their own silhouettes (icons_v2.py): they are the map's symbols.

Writes resources/images/ui/<da>/<name>.svg, white, for CSS masks and <img>.

Run: npm pack @phosphor-icons/core, unpack it, then
     python3 scripts/sovnation/icons_ui.py <unpacked>/package
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "resources/images/ui"

WEIGHT = {"atlas": "fill", "dossier": "duotone", "crise": "bold"}

# our name -> Phosphor's
ICONS = {
    "ai": "robot",
    "alliance": "handshake",
    "barricade": "barricade",
    "beetle": "bug-beetle",
    "bolt": "lightning",
    "book": "book-open-text",
    "brush": "paint-brush",
    "bug": "bug",
    "build": "hammer",
    "camera": "camera",
    "cart": "shopping-cart-simple",
    "chat": "chat-circle-text",
    "clan": "flag-banner",
    "clock": "clock",
    "coins": "coins",
    "cold": "thermometer-cold",
    "columns": "columns",
    "compass": "compass",
    "crown": "crown",
    "diamond": "diamond",
    "dice": "dice-five",
    "disconnected": "plugs",
    "donate-gold": "hand-coins",
    "donate-troops": "user-plus",
    "drought": "drop-slash",
    "embargo": "prohibit",
    "emoji": "smiley",
    "eye": "eye",
    "fast-forward": "fast-forward",
    "file": "file-text",
    "film": "film-strip",
    "fire": "fire",
    "flag": "flag",
    "flask": "flask",
    "flood": "drop-half",
    "gauge": "gauge",
    "globe": "globe-hemisphere-west",
    "heart": "heartbeat",
    "heat": "thermometer-hot",
    "help": "question",
    "hourglass": "hourglass-medium",
    "hurricane": "hurricane",
    "incognito": "detective",
    "infinity": "infinity",
    "info": "info",
    "leaf": "leaf",
    "learn": "graduation-cap",
    "lock": "lock",
    "map": "map-trifold",
    "medal": "medal",
    "megaphone": "megaphone",
    "monitor": "monitor",
    "moon": "moon",
    "mountains": "mountains",
    "nation": "bank",
    "newspaper": "newspaper",
    "pause": "pause",
    "peace": "peace",
    "picker": "eyedropper",
    "pin": "map-pin",
    "place": "cursor-click",
    "play": "play",
    "player": "user",
    "quake": "pulse",
    "ranking": "ranking",
    "report": "siren",
    "save": "floppy-disk",
    "settings": "gear-six",
    "share": "share-network",
    "shield": "shield-check",
    "skull": "skull",
    "snowflake": "snowflake",
    "sparkle": "sparkle",
    "sound": "speaker-high",
    "sound-off": "speaker-slash",
    "star": "star",
    "step": "skip-forward",
    "storm": "cloud-lightning",
    "strategy": "strategy",
    "sun": "sun",
    "swap-country": "user-switch",
    "sword": "sword",
    "target": "target",
    "team": "users",
    "trade-ship": "boat",
    "traitor": "heart-break",
    "trash": "trash",
    "trend-down": "trend-down",
    "trend-up": "trend-up",
    "tribe": "tent",
    "upgrade": "arrow-fat-lines-up",
    "virus": "virus",
    "warning": "warning",
    "waves": "waves",
    "wind": "wind",
    "wrench": "wrench",
}

# Stroke-only glyphs: the bold weight in every art direction.
LINES = {
    "arrow-left": "arrow-left",
    "break-alliance": "link-break",
    "check": "check",
    "chevron-down": "caret-down",
    "chevron-right": "caret-right",
    "chevron-up": "caret-up",
    "close": "x",
    "cycle": "arrows-clockwise",
    "enter": "sign-in",
    "exit": "sign-out",
    "export": "download-simple",
    "focus": "crosshair",
    "fullscreen": "arrows-out-simple",
    "fullscreen-exit": "arrows-in-simple",
    "link": "link",
    "max": "arrow-line-up",
    "minus": "minus",
    "plus": "plus",
    "replay": "arrow-counter-clockwise",
    "search": "magnifying-glass",
    "swap": "arrows-down-up",
    "trade": "arrows-left-right",
}


def read(package: Path, name: str, weight: str) -> str:
    svg = (package / f"assets/{weight}/{name}-{weight}.svg").read_text()
    body = re.sub(r"^<svg[^>]*>|</svg>\s*$", "", svg)
    attrs = 'fill="#fff"'
    if weight == "duotone":
        # The regular line is thin at 18px, and a 20% wash fades on paper.
        body = body.replace('opacity="0.2"', 'opacity="0.3"')
        attrs += ' stroke="#fff" stroke-width="6" stroke-linejoin="round"'
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" '
        f'width="256" height="256" {attrs}>{body}</svg>\n'
    )


def info_mark(package: Path) -> str:
    """The "i" of Phosphor's info icon without its ring, enlarged: the radial
    menu already draws a disc around it."""
    info = read(package, "info", "bold")
    dot = "M108,84a16,16,0,1,1,16,16A16,16,0,0,1,108,84Z"
    stem = (
        "M140,164.68V132a20,20,0,0,0-20-20,12,12,0,0,0-4,23.32V168"
        "a20,20,0,0,0,20,20,12,12,0,0,0,4-23.32Z"
    )
    path = f'<path transform="translate(128 128) scale(1.75) translate(-128 -128)" d="{dot}{stem}"/>'
    return re.sub(r"<path[^>]*/>", path, info)


def main() -> None:
    package = Path(sys.argv[1])
    for da, weight in WEIGHT.items():
        out = OUT / da
        out.mkdir(parents=True, exist_ok=True)
        for old in out.glob("*.svg"):
            if old.stem not in {*ICONS, *LINES, "info-mark"}:
                old.unlink()
        for ours, theirs in ICONS.items():
            (out / f"{ours}.svg").write_text(read(package, theirs, weight))
        for ours, theirs in LINES.items():
            (out / f"{ours}.svg").write_text(read(package, theirs, "bold"))
        (out / "info-mark.svg").write_text(info_mark(package))
    print(f"{len(ICONS) + len(LINES) + 1} icons x {len(WEIGHT)} in {OUT}")


if __name__ == "__main__":
    main()
