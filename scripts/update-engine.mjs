// Descarga la última versión de Path of Building (PoE2) y deja en engine/pob solo lo que usa la app.
// Uso: npm run engine:update   (necesita git)
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "engine", "pob");
const REPO = "https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git";

let source = process.argv[2]; // copia local opcional
let temp;
if (!source) {
  temp = mkdtempSync(join(tmpdir(), "pob-"));
  source = join(temp, "pob");
  execFileSync("git", ["clone", "--depth", "1", "--filter=blob:none", "--no-checkout", REPO, source], { stdio: "inherit" });
  execFileSync("git", ["-C", source, "config", "core.sparseCheckout", "true"]);
  writeFileSync(join(source, ".git", "info", "sparse-checkout"),
    ["/src/**", "/runtime/lua/**", "/LICENSE.md", "/manifest.xml", "!*.png", "!*.zst", "!*.webp", "!*.jpg", "!src/Export/"].join("\n") + "\n");
  execFileSync("git", ["-C", source, "checkout"], { stdio: "inherit" });
}

const versions = readdirSync(join(source, "src", "TreeData")).filter((d) => /^\d+_\d+$/.test(d))
  .sort((a, b) => { const [x, y] = [a, b].map((v) => v.split("_").map(Number)); return x[0] - y[0] || x[1] - y[1]; });
const latest = versions.at(-1);

rmSync(dest, { recursive: true, force: true });
const skip = [/[\\/]\.git([\\/]|$)/, /[\\/]src[\\/]Export([\\/]|$)/, /\.(png|zst|webp|jpg|ttf|tga|json)$/i];
for (const part of ["src", join("runtime", "lua"), "LICENSE.md", "manifest.xml"]) {
  cpSync(join(source, part), join(dest, part), {
    recursive: true,
    filter: (from) => {
      if (skip.some((r) => r.test(from))) return false;
      const m = from.match(/[\\/]TreeData[\\/](\d+_\d+)([\\/]|$)/);
      return !m || m[1] === latest;
    },
  });
}

// LuaJIT no acepta la primera línea "#@" de SimpleGraphic: se convierte en comentario.
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith(".lua")) {
      const text = readFileSync(p, "latin1");
      if (text.startsWith("#@")) writeFileSync(p, "--" + text, "latin1");
    }
  }
})(join(dest, "src"));

if (temp) rmSync(temp, { recursive: true, force: true });
const version = readFileSync(join(dest, "manifest.xml"), "utf8").match(/<Version number="([^"]+)"/)?.[1];
writeFileSync(join(root, "engine", "VERSION.json"), JSON.stringify({ pob: version, tree: latest.replace("_", ".") }) + "\n");
if (!existsSync(join(dest, "src", "Launch.lua"))) throw new Error("Copia incompleta");
console.log(`Motor actualizado: Path of Building ${version}, árbol ${latest.replace("_", ".")}`);
