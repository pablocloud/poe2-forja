// Lo más importante de cada versión. La app lo enseña una vez al reabrirse tras actualizarse.
// `npm version` no deja publicar una versión sin su entrada: ponla la primera, pensando en quien usa la app.
export const CHANGES = [
  {
    version: "1.1.0",
    news: [
      ["Buscador en los desplegables", "En las listas con más de 3 opciones puedes escribir para encontrar lo que quieres: skill, ascendencia, arma, base de una pieza y demás."],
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
  },
  {
    version: "0.2.0",
    news: [
      ["Árbol con los iconos del juego", "Cada pasiva lleva su icono y su marco, y tu ascendencia sale en el centro."],
      ["El equipo, como en tu inventario", "Cada pieza está en su hueco. Pulsa una para ver qué mods buscar."],
      ["Skills con sus supports enganchados", "Pulsa cualquier gema para leer lo que hace."],
      ["La app se actualiza sola", "Te avisa cuando hay una versión nueva y la instala si quieres."],
    ],
  },
];

const parts = (v) => v.split(".").map(Number);
export const newer = (a, b) => { const [x, y] = [parts(a), parts(b)]; const i = x.findIndex((n, k) => n !== y[k]); return i >= 0 && x[i] > y[i]; };

/** Novedades desde la versión `from` (sin ella, las de la última versión). */
export function newsFor(version, from) {
  const list = CHANGES.filter((c) => !newer(c.version, version));
  return (from ? list.filter((c) => newer(c.version, from)) : list.slice(0, 1)).flatMap((c) => c.news).slice(0, 6);
}
