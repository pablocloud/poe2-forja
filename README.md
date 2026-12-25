# PoE2 Forja

App de escritorio para **Mac, Windows y Linux** que monta una build completa de Path of Exile 2 a partir de lo que le pides con tus palabras:

> Una pathfinder con veneno que se juegue con una sola skill

Devuelve la skill principal con sus supports, el **árbol de pasivas** completo con ascendencia y orden de subida, y el **equipo** pieza a pieza: base, mods que buscar, runas, unción, joyas y únicos que encajan.

## Cómo decide

No usa plantillas ni servicios externos. Dentro de la app va el motor de cálculo de [Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) y cada decisión se mide con él:

1. `ui/parse.js` convierte la frase en requisitos. Se ven y se pueden corregir antes de generar.
2. Prueba todas las skills que cumplen los requisitos. Con «una sola skill» descarta las que necesitan preparación (combos, cargas, objetos colocados con límite…).
3. Elige supports, ascendencia, pasivas y mods de equipo, en ese orden y repasándolos, según cuánto suben el daño y el aguante. También exige resistencias, atributos, Espíritu y maná suficientes.

El resultado se puede llevar al planificador del juego (archivo `.build`) o a Path of Building (código).

### Límites

- El daño es el que calcula Path of Building contra un jefe normal. Lo que Path of Building no simula no cuenta en la elección.
- El buscador es voraz: da una build buena y coherente, no la mejor posible.
- No mira precios. El presupuesto limita el nivel de los mods, los supports y las runas.
- Los nombres de skills, objetos y pasivas van en inglés.

## Desarrollo

Necesitas [Node](https://nodejs.org) 20 o superior, [Rust](https://rustup.rs) y los [requisitos de Tauri](https://tauri.app/start/prerequisites/) de tu sistema.

```bash
npm install
npm run dev      # abre la app
npm run build    # instalador para el sistema en el que estás
npm test         # pruebas del intérprete de peticiones
```

Sin ventana, para probar el generador (la build sale como JSON):

```bash
cargo run --release --manifest-path src-tauri/Cargo.toml -- --generate '{"ascendancy":"Pathfinder","theme":"poison","oneSkill":true}'
```

Si en Mac falla al crear el `.dmg` (el paso que coloca los iconos en la ventana de Finder), usa `CI=true npm run build`, que se lo salta.

### Instaladores para los tres sistemas

`.github/workflows/release.yml` los crea en GitHub Actions. Sube una etiqueta (`git tag v0.1.0 && git push --tags`) o lánzalo a mano desde la pestaña *Actions*. La app de Mac lleva solo una firma local (ad hoc) y la de Windows ninguna, así que macOS y Windows avisarán la primera vez que los abras.

### Cuando salga un parche

```bash
npm run engine:update
```

Descarga la última versión de Path of Building y actualiza `engine/pob`. Prueba a generar un par de builds antes de publicar.

## Estructura

```
engine/gen.lua     generador: skill, supports, árbol, ascendencia y equipo
engine/host.lua    arranca el motor sin ventana
engine/pob/        copia recortada de Path of Building (no editar a mano)
src-tauri/         app nativa en Rust; ejecuta el motor en LuaJIT
ui/                interfaz, sin dependencias
scripts/           actualización del motor
```

## Licencias

`engine/pob` es de Path of Building Community y se distribuye con licencia MIT (`engine/pob/LICENSE.md`). Los datos del juego son de Grinding Gear Games. Proyecto de fans, sin relación con Grinding Gear Games.
