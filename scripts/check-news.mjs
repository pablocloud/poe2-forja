// npm la ejecuta sola antes de `npm version patch|minor|major` (script "preversion"): si la versión
// nueva no tiene sus novedades en ui/changelog.js, se para sin haber cambiado nada.
import { CHANGES } from "../ui/changelog.js";

const version = process.argv[2] || process.env.npm_new_version;
if (!CHANGES.some((c) => c.version === version && c.news.length && c.en?.length === c.news.length)) {
  console.error(`Falta contar las novedades de la versión ${version}: añádelas en ui/changelog.js, en español y en inglés, y repite.`);
  process.exit(1);
}
