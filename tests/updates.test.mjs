import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newsFor, newer } from "../ui/changelog.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("el actualizador, el enlace de descarga y los permisos apuntan al mismo repositorio", () => {
  const conf = JSON.parse(read("src-tauri/tauri.conf.json"));
  const repo = conf.plugins.updater.endpoints[0].match(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/latest\/download\/latest\.json$/)?.[1];
  assert.ok(repo);
  assert.equal(read("ui/updates.js").match(/REPO = "([^"]*)"/)[1], repo);
  const caps = read("src-tauri/capabilities/default.json");
  for (const p of [`https://github.com/${repo}/releases*`, "updater:default", "process:allow-restart"]) assert.ok(caps.includes(p), p);
  // Firmar exige la clave privada: solo en la compilación de GitHub, no en `npm run build`
  assert.ok(!conf.bundle.createUpdaterArtifacts);
  assert.equal(JSON.parse(read("src-tauri/tauri.release.conf.json")).bundle.createUpdaterArtifacts, true);
});

test("la versión es la misma en todos los archivos y tiene novedades", () => {
  const { version } = JSON.parse(read("package.json"));
  assert.equal(JSON.parse(read("src-tauri/tauri.conf.json")).version, version);
  assert.equal(read("src-tauri/Cargo.toml").match(/\nversion = "([^"]+)"/)[1], version);
  assert.ok(newsFor(version).length);
});

test("solo se cuentan las novedades de versiones posteriores", () => {
  assert.ok(newer("0.10.0", "0.9.3"));
  assert.ok(!newer("0.2.0", "0.2.0"));
  assert.equal(newsFor("0.2.0", "0.2.0").length, 0);
  assert.ok(newsFor("0.2.0", "0.1.0").length);
});
