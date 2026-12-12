<p align="center">
  <img src="resources/images/SovEmblem.png" alt="SovNation" width="160">
</p>

<h1 align="center">SovNation</h1>

<p align="center"><b>Conquer the map, one province at a time.</b><br>
A pixel-art territory conquest game on a detailed Earth, made by the MUN'int club.</p>

---

## Play

SovNation runs in the browser. The easiest way to launch it is GitHub
Codespaces, with nothing to install: see [LANCER.md](LANCER.md) (in French).

On your own machine (Node.js 24 and npm 12):

```bash
npm run inst   # installs the exact dependencies (never use npm install)
npm run dev    # starts the game on http://localhost:9000
```

## What's in it

- Solo games against the nations of the world, on one high-definition Earth.
- Private games between friends (coming next).
- Pixel art everywhere, with SovNation's own fonts, frames and icons.
- Two-tone countries in their flag colours.
- A real day and night cycle that travels across the map.
- English and French.

## Develop

```bash
npm test             # tests (Vitest)
npm run typecheck    # TypeScript
npm run lint         # Oxlint
npm run format       # Oxfmt
```

The code layout is described in [CLAUDE.md](CLAUDE.md) and [docs/](docs/).
SovNation's own interface lives in `src/client/sovnation/` and
`src/client/styles/sovnation/`; its fonts and pixel assets are drawn by the
scripts in `scripts/sovnation/`.

## Credits and licence

SovNation is a modified version of [OpenFront](https://github.com/openfrontio/OpenFrontIO),
© OpenFront and Contributors, itself a fork of WarFront.io. It is not affiliated
with OpenFront.

- Code: GNU Affero General Public License v3.0, see [LICENSE](LICENSE). The
  "© OpenFront and Contributors" notice stays visible in the game, as the
  licence requires.
- Assets: CC BY-SA 4.0, see [LICENSE-ASSETS](LICENSE-ASSETS) and
  [CREDITS.md](CREDITS.md).
- SovNation's fonts: SIL Open Font License 1.1, see
  `src/client/fonts/sovnation/LICENSE-SovFonts.txt`.
- Licence history: [LICENSING.md](LICENSING.md).
