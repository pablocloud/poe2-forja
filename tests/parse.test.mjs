import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRequest } from "../ui/parse.js";

const catalog = {
  ascendancies: [
    { class: "Ranger", name: "Pathfinder" }, { class: "Ranger", name: "Deadeye" }, { class: "Witch", name: "Infernalist" },
    { class: "Monk", name: "Invoker" }, { class: "Warrior", name: "Titan" }, { class: "Shadow", name: "Assassin" },
  ],
  skills: [{ name: "Poisonburst Arrow" }, { name: "Gas Arrow" }, { name: "Lightning Arrow" }, { name: "Barrage" }, { name: "Arc" }, { name: "Ice Strike" }],
};
const p = (t) => parseRequest(t, catalog);

test("la petición original", () => {
  const r = p("quiero una pathfinder con veneno y que solo tenga que usar una skill para jugar");
  assert.equal(r.ascendancy, "Pathfinder");
  assert.equal(r.class, "Ranger");
  assert.equal(r.theme, "poison");
  assert.equal(r.oneSkill, true);
  assert.equal(r.skill, null);
});

test("skill concreta, sin confundir el tipo de daño con su nombre", () => {
  const r = p("Deadeye con Lightning Arrow, nivel 80, barata");
  assert.equal(r.skill, "Lightning Arrow");
  assert.equal(r.level, 80);
  assert.equal(r.budget, 1);
});

test("nombres de una sola palabra no saltan por accidente", () => {
  assert.equal(p("una bruja de fuego con mucho arco").skill, null);
  assert.equal(p('sorceress con la skill arc').skill, "Arc");
});

test("clase, arma y enfoque en español", () => {
  const r = p("un guerrero con maza de dos manos que aguante mucho, daño físico");
  assert.equal(r.class, "Warrior");
  assert.equal(r.weapon, "Two Hand Mace");
  assert.equal(r.focus, "tanky");
  assert.equal(r.theme, "physical");
});

test("inglés y acentos", () => {
  const r = p("one button cold monk, endgame");
  assert.equal(r.class, "Monk");
  assert.equal(r.theme, "cold");
  assert.equal(r.oneSkill, true);
  assert.equal(r.budget, 3);
});

test("bastón de combate no es bastón", () => {
  assert.equal(p("monje con bastón de combate").weapon, "Quarterstaff");
  assert.equal(p("hechicera con bastón").weapon, "Staff");
});

test("«daño físico» no se lee como «no físico»", () => {
  assert.equal(p("daño físico").theme, "physical");
});

test("«sin veneno» no pide veneno", () => {
  assert.equal(p("asesina sin veneno, de caos").theme, "chaos");
});
