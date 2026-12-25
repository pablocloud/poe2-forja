// Prepara las actualizaciones automáticas. Se ejecuta una sola vez, en tu ordenador:
//   npm run updates:setup -- dueño/repositorio
// 1. Apunta la app a ese repositorio de GitHub.
// 2. Crea la clave que firma las actualizaciones en ~/.tauri/poe2-forja.key (si no existe) y pone la parte pública en la app.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "..");
const m = (process.argv[2] ?? "").trim().match(/^(?:https?:\/\/github\.com\/|git@github\.com:)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
if (!m) {
  console.error("Uso: npm run updates:setup -- dueño/repositorio");
  process.exit(2);
}
const repo = `${m[1]}/${m[2]}`;

function edit(file, pattern, text) {
  const path = join(root, file), before = readFileSync(path, "utf8");
  if (!pattern.test(before)) throw new Error(`No encuentro qué cambiar en ${file}`);
  writeFileSync(path, before.replace(pattern, () => text));
}
edit("src-tauri/tauri.conf.json", /https:\/\/github\.com\/[^/"]+\/[^/"]+\/releases\/latest\/download\/latest\.json/, `https://github.com/${repo}/releases/latest/download/latest.json`);
edit("src-tauri/capabilities/default.json", /https:\/\/github\.com\/[^/"]+\/[^/"]+\/releases\*/, `https://github.com/${repo}/releases*`);
edit("ui/updates.js", /REPO = "[^"]*"/, `REPO = "${repo}"`);

const key = join(homedir(), ".tauri", "poe2-forja.key");
if (!existsSync(key)) {
  mkdirSync(dirname(key), { recursive: true });
  execFileSync(process.execPath, [join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"), "signer", "generate", "--ci", "-w", key], { stdio: "ignore" });
}
edit("src-tauri/tauri.conf.json", /"pubkey": "[^"]*"/, `"pubkey": "${readFileSync(`${key}.pub`, "utf8").trim()}"`);

console.log(`Listo: la app buscará las versiones nuevas en github.com/${repo}

Te falta un paso en GitHub:
  1. Abre https://github.com/${repo}/settings/secrets/actions/new
  2. Nombre: TAURI_SIGNING_PRIVATE_KEY
  3. Valor: el contenido de ${key}

Guarda una copia de ese archivo y no lo subas a ningún sitio más. Sin él, las apps ya instaladas no podrán actualizarse.`);
