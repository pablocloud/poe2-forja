# Desarrollo de PoE2 Forja

## Compilar y probar

Necesitas [Node](https://nodejs.org) 22 o superior, [Rust](https://rustup.rs) y los [requisitos de Tauri](https://tauri.app/start/prerequisites/) de tu sistema.

```bash
npm install
npm run dev      # abre la app
npm run build    # instalador para el sistema en el que estás
npm test         # pruebas de la interfaz
cargo test --manifest-path src-tauri/Cargo.toml   # pruebas de la biblioteca de builds
```

Sin ventana, para probar el generador (la build sale como JSON):

```bash
cargo run --release --manifest-path src-tauri/Cargo.toml -- --generate '{"ascendancy":"Pathfinder","theme":"poison","oneSkill":true}'
```

Si en Mac falla al crear el `.dmg` (el paso que coloca los iconos en la ventana de Finder), usa `CI=true npm run build`, que se lo salta.

## Publicar versiones y actualizaciones automáticas

La app busca versiones nuevas en las *Releases* de GitHub 10 segundos después de abrirse y luego cada 6 horas. Si hay una, avisa con las novedades y ofrece **Actualizar ahora**, **Más tarde** u **Omitir esta versión**. Cada actualización va firmada y la app rechaza las que no lleven tu firma.

**Una sola vez**, antes del primer `git push`:

1. Crea en GitHub un repositorio **público**. Con uno privado la app no puede descargar las versiones.
2. Ejecuta `npm run updates:setup -- dueño/repositorio`. Apunta la app a ese repositorio, crea la clave de firma en `~/.tauri/poe2-forja.key` y pone la parte pública en `src-tauri/tauri.conf.json`. Haz commit del cambio.
3. En **Settings › Secrets and variables › Actions** añade el secret `TAURI_SIGNING_PRIVATE_KEY` con el contenido de esa clave. Guarda una copia: sin ella, las apps instaladas no podrán actualizarse.

**Con cada versión:**

1. Añade las novedades a `ui/changelog.js` y haz commit.
2. `npm version patch` (o `minor`) y `git push`.

Cada push a `main` compila los instaladores de los tres sistemas en GitHub Actions y los publica como `vX.Y.Z`. Si el número de versión no cambia, sustituye los instaladores de esa versión y las apps instaladas no avisan. La app de Mac lleva solo una firma local (ad hoc) y la de Windows ninguna, así que macOS y Windows avisarán la primera vez que se abra.

## Idiomas

La app está en español y en inglés. Los textos propios se escriben en español dentro de `t("…")` y su traducción va en `ui/lang/en.js`; `npm test` avisa si falta alguna. Los del juego están en `ui/lang/es.json`, que genera `npm run lang:update` con los textos oficiales del cliente. Los pocos que el juego no trae están traducidos a mano en `scripts/es-extra.json`. El motor siempre trabaja en inglés: `ui/game.js` traduce lo que se enseña, y los buscadores encuentran en los dos idiomas.

## Cuando salga un parche

```bash
npm run engine:update
npm run lang:update   # textos del juego en español; necesita Python 3
npm run art:update    # iconos; necesita Python 3 con `pip install pillow zstandard`
```

Descarga la última versión de Path of Building y actualiza `engine/pob`. Los iconos salen de Path of Building y de [repoe-fork](https://github.com/repoe-fork/poe2), y quedan en `ui/art`. Si falta la imagen de un objeto, la app enseña su nombre. Prueba a generar un par de builds antes de publicar.

## Cómo decide el generador

No usa plantillas ni servicios externos. Dentro de la app va el motor de cálculo de [Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) y cada decisión se mide con él:

1. `ui/parse.js` convierte la frase en requisitos. Se ven y se pueden corregir antes de generar.
2. Prueba todas las skills que cumplen los requisitos. Con «una sola skill» descarta las que necesitan preparación (combos, cargas, objetos colocados con límite…).
3. Elige supports, ascendencia, pasivas y mods de equipo, en ese orden y repasándolos, según cuánto suben el daño y el aguante. También exige resistencias, atributos, Espíritu y maná suficientes.

## Estructura

```
engine/gen.lua     generador (skill, supports, árbol, ascendencia y equipo) y edición de una build hecha
engine/host.lua    arranca el motor sin ventana
engine/pob/        copia recortada de Path of Building (no editar a mano)
src-tauri/         app nativa en Rust; ejecuta el motor en LuaJIT y guarda las builds
ui/                interfaz, sin dependencias
ui/art/            iconos del juego (los crea npm run art:update)
scripts/           motor, iconos y publicación de versiones
```
