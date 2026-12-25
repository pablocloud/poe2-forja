#!/usr/bin/env node
// Copia la versión de package.json a tauri.conf.json, Cargo.toml y Cargo.lock.
// npm la ejecuta sola dentro de `npm version patch|minor|major` (script "version" de package.json),
// así la app, el instalador y la release de GitHub llevan siempre el mismo número.
// Uso a mano: node scripts/sync-version.mjs [carpeta del proyecto]

import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || path.join(import.meta.dirname, '..'));
const file = (p) => path.join(root, p);
const { version } = JSON.parse(fs.readFileSync(file('package.json'), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  // El instalador .msi de Windows solo admite X.Y.Z numérico.
  console.error(`Versión no válida para los instaladores: ${version} (usa X.Y.Z)`);
  process.exit(1);
}

// Reemplazos de texto (no se reescribe el JSON entero para no cambiar el formato).
const edits = [
  ['src-tauri/tauri.conf.json', /("version"\s*:\s*")[^"]+(")/],
  ['src-tauri/Cargo.toml', /(\[package\][^[]*?\nversion\s*=\s*")[^"]+(")/],
  ['src-tauri/Cargo.lock', /(\nname = "poe2-forja"\nversion = ")[^"]+(")/],
];
for (const [rel, re] of edits) {
  const text = fs.readFileSync(file(rel), 'utf8');
  if (!re.test(text)) {
    console.error(`No encuentro la versión en ${rel}`);
    process.exit(1);
  }
  fs.writeFileSync(file(rel), text.replace(re, `$1${version}$2`));
}
console.log(`Versión ${version} en package.json, tauri.conf.json, Cargo.toml y Cargo.lock`);
