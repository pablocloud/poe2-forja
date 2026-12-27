// Lo más importante de cada versión. La app lo enseña una vez al reabrirse tras actualizarse.
// `news` va en español y `en` en inglés, con las mismas entradas y en el mismo orden.
// `npm version` no deja publicar una versión sin su entrada: ponla la primera, pensando en quien usa la app.
export const CHANGES = [
  {
    version: "1.5.0",
    news: [
      ["Las piezas lo enseñan todo", "Armadura, evasión, escudo de energía, bloqueo, daño y velocidad del arma, calidad y requisitos salen en la ficha, como en el juego."],
      ["Frascos y viales completos", "Ves cuánto recuperan, cuánto duran, qué hacen y sus cargas. Las builds nuevas también eligen sus mods."],
    ],
    en: [
      ["Items show everything", "Armour, evasion, energy shield, block, weapon damage and speed, quality and requirements are on the item card, as in the game."],
      ["Complete flasks and charms", "See how much they recover, how long they last, what they do and their charges. New builds also pick their mods."],
    ],
  },
  {
    version: "1.4.0",
    news: [
      ["Fallos y sugerencias", "Si algo no va o te gustaría algo más en la app, pulsa «Fallos y sugerencias», abajo a la izquierda, y escríbeme por Discord."],
      ["Donativos", "Si la app te sirve y quieres apoyarla, tienes el botón «Donar» al lado."],
    ],
    en: [
      ["Bugs and suggestions", "If something is broken or you'd like something added, press “Bugs and suggestions” at the bottom left and message me on Discord."],
      ["Donations", "If you find the app useful and want to support it, the “Donate” button is next to it."],
    ],
  },
  {
    version: "1.3.0",
    news: [
      ["Builds con mucho más daño", "El árbol y el equipo ya no se van a defensa cuando tienes aguante de sobra: esos puntos van a daño. Vuelve a montar tus builds para notarlo."],
      ["Maldiciones y marcas", "La app las prueba y añade la que más ayuda contra jefes. Con «Un solo botón» solo usa las que no hay que pulsar."],
      ["Más gemas de apoyo, runas y joyas", "Todos los presupuestos cuentan con más gemas de apoyo y joyas. Empezar de cero ahora también lleva runas."],
      ["Esbirros", "El DPS suma todos tus esbirros, no solo uno, y la app busca Espíritu para llevar más."],
    ],
    en: [
      ["Builds with much more damage", "The tree and gear no longer pile up defence once you are sturdy enough: those points go to damage. Build yours again to see it."],
      ["Curses and marks", "The app tries them and adds the one that helps most against bosses. With “Only one skill” it only uses those you don't have to press."],
      ["More support gems, runes and jewels", "Every budget now counts on more support gems and jewels. Starting from scratch gets runes too."],
      ["Minions", "DPS adds up all your minions instead of just one, and the app looks for Spirit to bring more."],
    ],
  },
  {
    version: "1.2.0",
    news: [
      ["En español y en inglés", "Elige el idioma abajo a la derecha. Cambia toda la app, también los nombres de habilidades, objetos y pasivas y sus efectos, con los textos del juego."],
      ["Busca en cualquiera de los dos idiomas", "Con la app en español, «poisonburst» encuentra la Flecha de estallido venenoso. También puedes pedir la build en inglés."],
    ],
    en: [
      ["In English and Spanish", "Pick the language at the bottom right. It changes the whole app, including the names and effects of skills, items and passives, using the game's own text."],
      ["Search in either language", "Every search box finds things by their English or Spanish name. You can also ask for your build in either one."],
    ],
  },
  {
    version: "1.1.0",
    news: [
      ["Buscador en los desplegables", "En las listas con más de 3 opciones puedes escribir para encontrar lo que quieres: skill, ascendencia, arma, base de una pieza y demás."],
    ],
    en: [
      ["Search in the drop-down lists", "In lists with more than 3 options you can type to find what you want: skill, ascendancy, weapon, item base and so on."],
    ],
  },
  {
    version: "1.0.0",
    news: [
      ["Edita el árbol", "Pulsa «Editar pasivas» y coge o quita las que quieras. Antes de pulsar ves cuántos puntos cuesta y cuánto cambian el daño y el aguante."],
      ["Edita el equipo", "Cambia la base, los mods y su valor, las runas, la unción o pon un único. También puedes dejar que la app elija los mods de una pieza."],
      ["Guarda tus builds en carpetas", "Están en «Mis builds». Puedes crear carpetas dentro de otras, renombrarlas y moverlo todo."],
      ["Deshacer y rehacer", "Cada cambio se puede deshacer, y lo que no guardes sigue ahí al volver a abrir la app."],
    ],
    en: [
      ["Edit the tree", "Press “Edit passives” and take or remove the ones you want. Before you click, you see how many points it costs and how much damage and toughness change."],
      ["Edit your gear", "Change the base, the mods and their values, the runes and the anoint, or put on a unique. You can also let the app pick the mods of an item."],
      ["Save your builds in folders", "They are in “My builds”. You can create folders inside other folders, rename them and move everything around."],
      ["Undo and redo", "Every change can be undone, and anything you don't save is still there when you open the app again."],
    ],
  },
  {
    version: "0.2.0",
    news: [
      ["Árbol con los iconos del juego", "Cada pasiva lleva su icono y su marco, y tu ascendencia sale en el centro."],
      ["El equipo, como en tu inventario", "Cada pieza está en su hueco. Pulsa una para ver qué mods buscar."],
      ["Skills con sus supports enganchados", "Pulsa cualquier gema para leer lo que hace."],
      ["La app se actualiza sola", "Te avisa cuando hay una versión nueva y la instala si quieres."],
    ],
    en: [
      ["Tree with the game's icons", "Every passive has its icon and frame, and your ascendancy is shown in the middle."],
      ["Gear laid out like your inventory", "Every item is in its slot. Click one to see which mods to look for."],
      ["Skills with their supports linked", "Click any gem to read what it does."],
      ["The app updates itself", "It tells you when there is a new version and installs it if you want."],
    ],
  },
];

const parts = (v) => v.split(".").map(Number);
export const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };

/** Novedades desde la versión `from` (sin ella, las de la última versión), en el idioma `lang`. */
export function newsFor(version, from, lang = "es") {
  const list = CHANGES.filter((c) => !newer(c.version, version));
  return (from ? list.filter((c) => newer(c.version, from)) : list.slice(0, 1)).flatMap((c) => (lang === "en" ? c.en : c.news)).slice(0, 6);
}
