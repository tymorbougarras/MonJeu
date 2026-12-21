/**
 * Turns a production build (static/, from `npm run build-prod`) into a
 * folder that any plain web host can serve: the solo test build.
 *
 * There is no game server there, so only solo games work (they run entirely
 * in the browser) and the home page shows online play as coming soon.
 *
 *   npm run build-solo                # → dist-solo/
 *   npx tsx scripts/sovnation/buildStatic.ts <outDir>
 *
 * Host it at the root of a (sub)domain, e.g. jeu.munint.fr: the bundle asks
 * for /assets/… from the root. For a sub-folder, build with
 * CDN_BASE=https://example.org/folder instead.
 */
import { execFileSync } from "child_process";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { gzipSync } from "zlib";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const staticDir = path.join(root, "static");
const outDir = path.resolve(process.argv[2] ?? path.join(root, "dist-solo"));

// The page is rendered like the per-version page the static Worker serves
// (RenderHtml perServer false). No API: its host never resolves.
process.env.GAME_ENV ??= "prod";
process.env.DOMAIN ??= "invalid";
process.env.TURNSTILE_SITE_KEY ??= "1x00000000000000000000AA";
// The commit built from: the page links to its source (SourceLink.ts).
process.env.GIT_COMMIT ??= headCommit();
process.env.CDN_BASE ??= "";

// Only Earth is playable; the tutorial and the settings preview (Australia)
// need their own maps. The rest (~800 MB) stays out of the upload.
const KEEP_MAPS = new Set(["world4000", "tutorial", "australia"]);

/** Never asked for, and 1.3 MB each. */
const UNUSED_IMAGES = ["TradingIconWhite", "StopIconWhite"];

const SOLO_FLAG = "<script>window.__SOV_SOLO_ONLY__ = true;</script>";

// OVH and other Apache hosts: right types for the map and sprite files,
// long caching for the hashed assets, never for the page itself.
const HTACCESS = `# SovNation solo build
Options -Indexes
AddType application/octet-stream .bin
AddType application/json .json
AddType image/webp .webp
AddType application/wasm .wasm
<IfModule mod_headers.c>
  <FilesMatch "\\.(js|css|png|webp|jpg|svg|bin|woff2|mp3|ogg)$">
    Header set Cache-Control "public, max-age=31536000, immutable"
  </FilesMatch>
  <FilesMatch "^index\\.html$">
    Header set Cache-Control "no-cache"
  </FilesMatch>
</IfModule>
<IfModule mod_deflate.c>
  AddOutputFilterByType DEFLATE text/html text/css application/javascript application/json image/svg+xml application/octet-stream
</IfModule>
# A link like /game/abc opens the page; a missing file stays a 404.
<IfModule mod_rewrite.c>
  RewriteEngine On
  RewriteCond %{REQUEST_FILENAME} !-f
  RewriteCond %{REQUEST_FILENAME} !-d
  RewriteCond %{REQUEST_URI} !\\.[a-zA-Z0-9]+$
  RewriteRule ^ /index.html [L]
</IfModule>
`;

/** The full id of the commit checked out, or "solo" outside a git checkout. */
function headCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: root,
      encoding: "utf8",
    }).trim();
  } catch {
    return "solo";
  }
}

async function main() {
  try {
    await fs.access(path.join(staticDir, "index.html"));
  } catch {
    throw new Error("static/index.html is missing: run npm run build-prod");
  }
  const { renderHtmlContent } = await import("../../src/server/RenderHtml");
  let html = await renderHtmlContent(path.join(staticDir, "index.html"), {
    perServer: false,
  });
  if (!html.includes("</head>")) throw new Error("index.html has no </head>");
  // Turnstile only guards online games: no third-party script in solo.
  html = html.replace(
    /\s*<!-- Cloudflare Turnstile -->\s*<script\s+src="https:\/\/challenges\.cloudflare\.com[^>]*><\/script>/,
    "",
  );
  html = html.replace("</head>", `  ${SOLO_FLAG}\n  </head>`);

  await fs.rm(outDir, { recursive: true, force: true });
  await fs.cp(staticDir, outDir, { recursive: true });
  const mapsDir = path.join(outDir, "_assets", "maps");
  for (const name of await fs.readdir(mapsDir)) {
    if (!KEEP_MAPS.has(name)) {
      await fs.rm(path.join(mapsDir, name), { recursive: true, force: true });
    }
  }
  // The host sends .bin files uncompressed: they are gzipped here, and
  // FetchGameMapLoader unzips them (the Earth: 8.1 MB down to about 1).
  for (const name of KEEP_MAPS) {
    const dir = path.join(mapsDir, name);
    for (const file of await fs.readdir(dir).catch(() => [])) {
      if (!file.endsWith(".bin")) continue;
      const full = path.join(dir, file);
      await fs.writeFile(full, gzipSync(await fs.readFile(full), { level: 9 }));
    }
  }
  // Pictures nothing in the solo build asks for.
  const images = path.join(outDir, "_assets", "images");
  for (const file of await fs.readdir(images)) {
    if (UNUSED_IMAGES.some((name) => file.startsWith(`${name}.`))) {
      await fs.rm(path.join(images, file));
    }
  }
  await fs.writeFile(path.join(outDir, "index.html"), html);
  await fs.writeFile(path.join(outDir, ".htaccess"), HTACCESS);
  console.log(`Solo build written to ${outDir}`);
}

await main();
