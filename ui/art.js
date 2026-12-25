// Imágenes del juego (ui/art, creadas con npm run art:update).
let art = { bases: {}, uniques: {}, gems: {}, icons: { index: {}, cols: 1, cell: 1 }, frames: { index: {}, cols: 1, cell: 1 } };

export async function loadArt() {
  art = await (await fetch("art/art.json")).json();
  return art;
}

export const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const ascArt = (name) => `art/asc/${slug(name)}.webp`;

const file = (entry) => (entry ? { src: `art/items/${entry[0]}.webp`, w: entry[1], h: entry[2] } : null);
export const itemArt = (base, unique) => file(unique && art.uniques[unique]) ?? file(art.bases[base] ?? art.bases[base.replace("Runeforged ", "")]);
export const emotionArt = (name) => file(art.bases[`Distilled ${name}`]) ?? file(art.bases[name]);
export const gemArt = (name) => { const g = art.gems[name]; return g ? { src: `art/items/${g[0]}.webp`, color: g[1] } : null; };

/** Estilo CSS para enseñar un icono de pasiva a `size` píxeles, recortado de la hoja. */
export function passiveStyle(icon, size) {
  const { index, cols, cell } = art.icons;
  const i = index[icon];
  if (i === undefined) return null;
  const k = size / cell;
  return `width:${size}px;height:${size}px;background:url(art/nodes.webp) -${(i % cols) * cell * k}px -${Math.floor(i / cols) * cell * k}px / ${cols * cell * k}px auto`;
}
