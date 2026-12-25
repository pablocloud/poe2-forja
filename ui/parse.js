// Convierte una petición en lenguaje natural (español o inglés) en requisitos para el motor.
// No usa ningún servicio externo: son reglas, y la interfaz deja corregir cada una.

const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const ASCENDANCY_ALIASES = {
  Pathfinder: ["pathfinder", "rastreadora", "rastreador", "pf"],
  Deadeye: ["deadeye", "francotiradora", "francotirador", "tiradora", "tirador", "ojo certero"],
  Titan: ["titan"],
  Warbringer: ["warbringer", "adalid de guerra", "adalid"],
  "Smith of Kitava": ["smith of kitava", "smith", "herrero"],
  Infernalist: ["infernalist", "infernalista"],
  "Blood Mage": ["blood mage", "mago de sangre", "maga de sangre"],
  Lich: ["lich", "liche"],
  Stormweaver: ["stormweaver", "tejetormentas"],
  Chronomancer: ["chronomancer", "cronomante"],
  "Disciple of Varashta": ["disciple of varashta", "varashta"],
  Amazon: ["amazon", "amazona"],
  "Spirit Walker": ["spirit walker", "caminante espiritual"],
  Ritualist: ["ritualist", "ritualista"],
  Tactician: ["tactician", "tactico", "estratega"],
  Witchhunter: ["witchhunter", "cazabrujas", "cazador de brujas"],
  "Gemling Legionnaire": ["gemling legionnaire", "gemling", "legionario gemita", "gemita"],
  "Martial Artist": ["martial artist", "artista marcial"],
  Invoker: ["invoker", "invocador", "invocadora"],
  "Acolyte of Chayula": ["acolyte of chayula", "acolito de chayula", "chayula"],
  Oracle: ["oracle", "oraculo"],
  Shaman: ["shaman", "chaman"],
  "Master at Arms": ["master at arms", "maestro de armas"],
  Knight: ["knight", "caballero"],
  Assassin: ["assassin", "asesino", "asesina"],
  Infiltrator: ["infiltrator", "infiltrado", "infiltrada", "infiltrador", "infiltradora"],
};

const CLASSES = {
  Ranger: ["ranger", "exploradora", "explorador", "guardabosques", "arquera", "arquero"],
  Huntress: ["huntress", "cazadora"],
  Warrior: ["warrior", "guerrero", "guerrera"],
  Mercenary: ["mercenary", "mercenario", "mercenaria"],
  Monk: ["monk", "monje"],
  Witch: ["witch", "bruja", "brujo"],
  Sorceress: ["sorceress", "hechicera", "hechicero"],
  Druid: ["druid", "druida"],
  Duelist: ["duelist", "duelista"],
  Shadow: ["shadow", "sombra"],
};

const THEMES = [
  ["poison", ["veneno", "venenos", "venenosa", "venenoso", "envenenar", "poison", "toxic", "toxico"]],
  ["bleed", ["sangrado", "sangrar", "hemorragia", "bleed", "bleeding"]],
  ["ignite", ["ignite", "ignicion", "quemadura", "quemar", "burning"]],
  ["minion", ["minion", "minions", "esbirro", "esbirros", "invocaciones", "summoner", "esqueletos", "mascotas"]],
  ["cold", ["frio", "hielo", "cold", "ice", "congelar", "freeze"]],
  ["lightning", ["rayo", "rayos", "relampago", "electrico", "lightning", "shock"]],
  ["fire", ["fuego", "fire"]],
  ["chaos", ["caos", "chaos"]],
  ["physical", ["fisico", "fisica", "physical"]],
];

const WEAPONS = [
  ["Two Hand Mace", ["maza de dos manos", "maza a dos manos", "two hand mace", "two handed mace", "2h mace"]],
  ["Two Hand Sword", ["espada de dos manos", "espada a dos manos", "mandoble", "two hand sword", "two handed sword", "2h sword"]],
  ["Two Hand Axe", ["hacha de dos manos", "hacha a dos manos", "two hand axe", "two handed axe", "2h axe"]],
  ["Crossbow", ["ballesta", "crossbow"]],
  ["Bow", ["arco", "bow"]],
  ["Spear", ["lanza", "spear"]],
  ["Quarterstaff", ["baston de combate", "quarterstaff", "quarter staff"]],
  ["Staff", ["baculo", "staff"]],
  ["Quarterstaff", ["baston"]],
  ["Wand", ["varita", "wand"]],
  ["Dagger", ["daga", "dagas", "dagger"]],
  ["Claw", ["garra", "garras", "claw"]],
  ["Flail", ["mangual", "flail"]],
  ["Talisman", ["talisman"]],
  ["One Hand Mace", ["maza", "mace"]],
  ["One Hand Sword", ["espada", "sword"]],
  ["One Hand Axe", ["hacha", "axe"]],
];

const has = (text, word) => new RegExp(`(^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`).test(text);
const any = (text, words) => words.some((w) => has(text, w));

/**
 * @param {string} input
 * @param {{ascendancies:{class:string,name:string}[], skills:{name:string}[]}} catalog
 * @param {Record<string, string>} spanish nombres de las skills en español, por su nombre en inglés
 */
export function parseRequest(input, catalog, spanish = {}) {
  let text = norm(input);
  const r = { class: null, ascendancy: null, theme: null, weapon: null, skill: null, oneSkill: false, level: 90, budget: 2, focus: "balanced", uniques: true };

  // La skill se busca primero, y la más larga gana ("Poisonburst Arrow" antes que "Arrow")
  const skills = (catalog?.skills ?? []).flatMap((s) => [s.name, spanish[s.name]].filter(Boolean).map((called) => ({ name: s.name, called: norm(called) })))
    .sort((a, b) => b.called.length - a.called.length);
  for (const s of skills) {
    const n = s.called;
    // Nombres de una palabra corta o común solo cuentan si van entre comillas o tras "con/usando la skill"
    const single = !n.includes(" ");
    const ok = single
      ? new RegExp(`["'«]${n}["'»]|(skill|habilidad)( de| llamada| called)? ${n}(?![a-z])|(^|[^a-z])${n} (skill|build)(?![a-z])`).test(text)
      : has(text, n);
    if (ok) {
      r.skill = s.name;
      text = text.replace(n, " ");
      break;
    }
  }

  for (const a of catalog?.ascendancies ?? []) {
    if (any(text, ASCENDANCY_ALIASES[a.name] ?? [norm(a.name)])) {
      r.ascendancy = a.name;
      r.class = a.class;
      break;
    }
  }
  if (!r.class) for (const [c, words] of Object.entries(CLASSES)) if (any(text, words)) { r.class = c; break; }

  // Si se nombran varios tipos de daño, manda el que aparece antes
  let first = Infinity;
  for (const [theme, words] of THEMES) {
    for (const w of words) {
      const m = text.search(new RegExp(`(^|[^a-z])${w}(?![a-z])`));
      if (m >= 0 && m < first && !new RegExp(`(?:^|[^a-z])(sin|no|without) (dano (de )?)?${w}`).test(text)) { first = m; r.theme = theme; }
    }
  }
  for (const [weapon, words] of WEAPONS) if (any(text, words)) { r.weapon = weapon; break; }
  // En el juego, «bastón» es el de combate y el de los hechizos se llama «báculo», pero mucha gente dice bastón a los dos
  if (r.weapon === "Quarterstaff" && ["Witch", "Sorceress", "Druid"].includes(r.class) && !any(text, ["baston de combate", "quarterstaff", "quarter staff"])) r.weapon = "Staff";

  r.oneSkill = /(un[ao]?|1|sol[ao]|unic[ao]|one|single|just one|only one)\s+(sol[ao]\s+|unic[ao]\s+)?(skill|habilidad|boton|tecla|button|hechizo|ataque)|one[- ]?button|1[- ]?button|monoboton/.test(text);

  const lvl = text.match(/(?:nivel|level|lvl|nv)\.?\s*(\d{1,3})/);
  if (lvl) r.level = Math.min(100, Math.max(10, Number(lvl[1])));

  if (/barat|sin gastar|poco (dinero|presupuesto|divine)|empezar|starter|league start|inicio de liga|ssf|cheap|(low|small|tight|on a) budget|budget (build|friendly)|budget-friendly/.test(text)) r.budget = 1;
  if (/sin limite|presupuesto alto|(high|big|large|unlimited|huge) budget|money is no|mucho presupuesto|car[ao]\b|endgame|end game|min ?max|no budget|expensive/.test(text)) r.budget = 3;

  if (/tanque|tanky|aguant|resistente|no (me )?(muer|morir)|(not|never|doesnt|dont|doesn.t|don.t) die|surviv|sturdy|defensiv|segur[ao]|\bsafe\b|hardcore|\bhc\b|superviv/.test(text)) r.focus = "tanky";
  else if (/mucho dano|maximo dano|mas dano|(max|maximum|high|most|more|big|lots of) damage|glass|bossing|matar (bosses|jefes)|\bdps\b/.test(text)) r.focus = "damage";

  if (/sin unic|sin objetos unic|(no|without) uniques|no unique items|solo raros|ssf/.test(text)) r.uniques = false;
  return r;
}

export const LABELS = {
  theme: { poison: "Veneno", bleed: "Sangrado", ignite: "Quemadura", minion: "Esbirros", cold: "Hielo", lightning: "Rayo", fire: "Fuego", chaos: "Caos", physical: "Físico" },
  focus: { damage: "Más daño", balanced: "Equilibrada", tanky: "Más aguante" },
  budget: { 1: "Empezar de cero", 2: "Medio", 3: "Alto" },
  weapon: { Bow: "Arco", Crossbow: "Ballesta", Spear: "Lanza", Quarterstaff: "Bastón", Staff: "Báculo", Wand: "Varita", Dagger: "Daga", Claw: "Garra", Flail: "Mangual", Talisman: "Talismán",
    "One Hand Mace": "Maza de una mano", "Two Hand Mace": "Maza de dos manos", "One Hand Sword": "Espada de una mano", "Two Hand Sword": "Espada de dos manos", "One Hand Axe": "Hacha de una mano", "Two Hand Axe": "Hacha de dos manos" },
};
