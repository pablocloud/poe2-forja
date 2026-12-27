<div align="center">

<img src="src-tauri/icons/128x128@2x.png" width="112" alt="">

# PoE2 Forja

**Di qué quieres jugar y te monta la build de Path of Exile 2 entera.**

[![Última versión](https://img.shields.io/github/v/release/pablocloud/poe2-forja?label=versi%C3%B3n&color=c88d34)](https://github.com/pablocloud/poe2-forja/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/pablocloud/poe2-forja/total?label=descargas&color=c88d34)](https://github.com/pablocloud/poe2-forja/releases)

[![Donar con PayPal](https://img.shields.io/badge/Donar-PayPal-c88d34?style=for-the-badge&logo=paypal&logoColor=white)](https://www.paypal.com/paypalme/PabloVerdugo168)
[![Fallos y sugerencias por Discord: mundosvt](https://img.shields.io/badge/Fallos_y_sugerencias-Discord%3A_mundosvt-5865F2?style=for-the-badge&logo=discord&logoColor=white)](https://discord.com/channels/@me)

[**Descargar para Windows**](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Windows-Setup.exe) ·
[**Mac**](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-macOS.dmg) ·
[**Linux**](#descargar)

</div>

![Una build terminada: el árbol de pasivas con el daño y la vida arriba](docs/img/build.webp)

Escribe algo como esto:

> Una pathfinder con veneno que se juegue con una sola skill

Y la app te devuelve la habilidad principal con sus gemas de apoyo, el árbol de pasivas con la ascendencia y el orden de subida, y el equipo pieza a pieza. Lo calcula todo en tu ordenador con el motor de [Path of Building](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2), sin plantillas y sin cuenta. Suele tardar unos minutos.

## Qué puedes hacer

### Pedirla con tus palabras

Di la clase, el tipo de daño, el arma, el nivel, el presupuesto o si quieres pulsar un solo botón. Antes de montarla ves lo que ha entendido y puedes corregirlo.

![Pantalla de inicio con ejemplos de builds](docs/img/inicio.webp)

### Cambiar las pasivas

Coge o quita nodos del árbol. Al pasar el ratón por uno ves cuántos puntos son y cuánto cambian el daño y la vida efectiva. También puedes buscar pasivas por nombre o por efecto, y mover el nivel para ver qué coger mientras subes.

![Árbol en modo edición, con el efecto de coger una pasiva](docs/img/arbol.webp)

### Cambiar el equipo

Cada pieza está en su hueco, como en tu inventario. Cambia la base, los mods y su valor, las runas o la unción, o pon un único. Si no sabes qué mods buscar, la app los elige por ti.

![Editor de una pieza de equipo](docs/img/equipo.webp)

### Ver las habilidades y sus apoyos

Pulsa cualquier gema para leer lo que hace. Si prefieres otra habilidad, la app te enseña las que también probó.

![Habilidad principal con sus gemas de apoyo](docs/img/skills.webp)

### Guardar tus builds en carpetas

Ordénalas como quieras, con carpetas dentro de otras. Puedes deshacer cada cambio, y lo que no guardes sigue ahí al volver a abrir la app.

![Biblioteca de builds guardadas en carpetas](docs/img/mis-builds.webp)

### Llevarla al juego

Guarda un archivo `.build` para el planificador de Path of Exile 2 y tendrás el árbol, las gemas y el equipo como guía dentro del juego. También puedes copiar el código para Path of Building.

La app está **en español y en inglés**, con los textos oficiales del juego.

## Descargar

| Sistema | Archivo |
|---|---|
| Windows 10 y 11 | [Instalador .exe](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Windows-Setup.exe) o [.msi](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Windows.msi) |
| macOS (Apple Silicon e Intel) | [.dmg](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-macOS.dmg) |
| Linux | [.AppImage](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Linux.AppImage), [.deb](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Linux.deb) o [.rpm](https://github.com/pablocloud/poe2-forja/releases/latest/download/PoE2-Forja-Linux.rpm) |

La app no lleva certificados de pago de Apple ni de Microsoft, así que el sistema avisa la primera vez que la abres:

- **Windows:** pulsa *Más información* y luego *Ejecutar de todas formas*.
- **macOS:** ábrela una vez, ve a *Ajustes del Sistema › Privacidad y seguridad* y pulsa *Abrir igualmente*.

Después se actualiza sola: te avisa cuando hay una versión nueva y la instala si quieres. Es para lo único que se conecta a internet, y se puede desactivar.

## Qué esperar

- El daño es el que calcula Path of Building contra un jefe normal. Lo que Path of Building no simula no cuenta.
- La build es buena y coherente, pero no la mejor posible: la app no prueba todas las combinaciones.
- No mira precios. El presupuesto limita la calidad del equipo y las gemas.

¿Algo falla o te gustaría algo más en la app? Escribe por Discord a **mundosvt** o [cuéntalo aquí](https://github.com/pablocloud/poe2-forja/issues).

<details>
<summary>¿Dónde se guardan mis builds?</summary>

Son archivos `.json` normales, en la carpeta `builds` de los datos de la app. Copiar esa carpeta sirve de copia de seguridad.

| Sistema | Carpeta |
|---|---|
| Windows | `%APPDATA%\com.poe2forja.app\builds` |
| macOS | `~/Library/Application Support/com.poe2forja.app/builds` |
| Linux | `~/.local/share/com.poe2forja.app/builds` |

</details>

## Para desarrolladores

Está hecha con [Tauri](https://tauri.app), Rust y el motor de Path of Building en LuaJIT. Con [Node](https://nodejs.org) 22 y [Rust](https://rustup.rs) instalados:

```bash
npm install
npm run dev
```

En [docs/DESARROLLO.md](docs/DESARROLLO.md) está cómo decide el generador, la estructura del código, los idiomas y cómo publicar una versión.

## Licencias

`engine/pob` es de Path of Building Community y se distribuye con [licencia MIT](engine/pob/LICENSE.md). Los datos y las imágenes del juego son de Grinding Gear Games.

PoE2 Forja es un proyecto de fans, sin relación con Grinding Gear Games.
