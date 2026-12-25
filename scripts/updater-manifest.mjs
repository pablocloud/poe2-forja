#!/usr/bin/env node
// Escribe latest.json, el archivo que consulta el actualizador de la app (plugins.updater en tauri.conf.json).
// Uso: node scripts/updater-manifest.mjs <carpeta> <versión> <url base de las descargas> [archivo de notas]
// La carpeta tiene los instaladores con su nombre final y, al lado, sus firmas .sig (las crea
// `tauri build` con createUpdaterArtifacts y la clave TAURI_SIGNING_PRIVATE_KEY).
// Con PARTIAL=1 omite los sistemas que falten (solo para pruebas locales).

import fs from 'node:fs';
import path from 'node:path';
import { CHANGES } from '../ui/changelog.js';

const [dir, version, baseUrl, notesFile] = process.argv.slice(2);
if (!dir || !version || !baseUrl) {
  console.error('uso: updater-manifest.mjs <carpeta> <versión> <url base> [notas]');
  process.exit(2);
}

// Archivo que instala cada plataforma. El plugin busca primero «sistema-arquitectura-instalador»
// (según cómo se instaló la app) y si no, «sistema-arquitectura».
const MAC = 'PoE2-Forja-macOS.app.tar.gz'; // .dmg universal: el mismo .app para los dos
const FILES = {
  'darwin-aarch64': MAC,
  'darwin-x86_64': MAC,
  'windows-x86_64': 'PoE2-Forja-Windows-Setup.exe',
  'windows-x86_64-nsis': 'PoE2-Forja-Windows-Setup.exe',
  'windows-x86_64-msi': 'PoE2-Forja-Windows.msi',
  'linux-x86_64': 'PoE2-Forja-Linux.AppImage',
  'linux-x86_64-appimage': 'PoE2-Forja-Linux.AppImage',
  'linux-x86_64-deb': 'PoE2-Forja-Linux.deb',
  'linux-x86_64-rpm': 'PoE2-Forja-Linux.rpm',
};

const platforms = {};
const missing = [];
for (const [platform, file] of Object.entries(FILES)) {
  const sig = path.join(dir, `${file}.sig`);
  if (!fs.existsSync(path.join(dir, file)) || !fs.existsSync(sig)) { missing.push(`${platform} (${file})`); continue; }
  platforms[platform] = { signature: fs.readFileSync(sig, 'utf8').trim(), url: `${baseUrl.replace(/\/$/, '')}/${file}` };
}
if (missing.length && process.env.PARTIAL !== '1') {
  console.error(`Faltan instaladores o firmas para: ${missing.join(', ')}`);
  process.exit(1);
}
if (!Object.keys(platforms).length) {
  console.error('No hay ningún instalador firmado');
  process.exit(1);
}

// Notas que enseña la app al avisar: las novedades de ui/changelog.js en español («- texto») y en inglés («en: texto»,
// que las versiones anteriores a la 1.2.0 no miran). Si la versión no las tiene, las del archivo de notas.
const news = CHANGES.find((c) => c.version === version);
const text = (entries, mark) => entries.map(([title, what]) => `${mark}${title}. ${what}`);
const notes = news ? [...text(news.news, '- '), '', ...text(news.en, 'en: ')].join('\n') : notesFile ? fs.readFileSync(notesFile, 'utf8').trim() : '';

const manifest = {
  version,
  notes,
  pub_date: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  platforms,
};
fs.writeFileSync(path.join(dir, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`latest.json ${version}: ${Object.keys(platforms).join(', ')}`);
