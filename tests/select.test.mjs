import assert from "node:assert/strict";
import test from "node:test";
import { matches } from "../ui/select.js";

const items = [{ text: "Bastón de combate" }, { text: "Hacha de dos manos" }, { text: "Maza de dos manos" }, { text: "Shortbow, nivel 5", group: "Bow" }];
const find = (q) => matches(items, q).map((i) => i.text);

test("el buscador ignora tildes, mayúsculas y el orden de las palabras", () => {
  assert.deepEqual(find("BASTON"), ["Bastón de combate"]);
  assert.deepEqual(find("dos maza"), ["Maza de dos manos"]);
  assert.equal(find("  ").length, items.length);
  assert.deepEqual(find("ballesta"), []);
});

test("también encuentra por el nombre del grupo", () => assert.deepEqual(find("bow 5"), ["Shortbow, nivel 5"]));
