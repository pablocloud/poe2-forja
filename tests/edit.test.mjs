import assert from "node:assert/strict";
import test from "node:test";
import { keepMods, rollLine } from "../ui/edit.js";
import { movedPath, nameOf, parentOf } from "../ui/library.js";

test("los mods se numeran igual que en el motor", () => {
  assert.equal(rollLine("+(10-20) to Strength", 0.5), "+15 to Strength");
  assert.equal(rollLine("Adds (21-31) to (36-53) Physical Damage", 0.55), "Adds 27 to 45 Physical Damage");
  assert.equal(rollLine("Leeches (5-5.9)% of Physical Damage", 0.5), "Leeches 5.45% of Physical Damage");
  assert.equal(rollLine("+(-20--10) to Spirit", 1), "-10 to Spirit");
  assert.equal(rollLine("+3 to Level of all Projectile Skills", 1), "+3 to Level of all Projectile Skills");
});

test("al cambiar de base se quedan los mods que también salen en la nueva", () => {
  const families = [{ type: "Prefix", group: "Life", tiers: [{ id: "Life2", ranges: ["+(50-60)"] }, { id: "Life1", ranges: ["+(10-20)"] }] }];
  const kept = keepMods([{ id: "Life1", roll: 0.2 }, { id: "Life2" }, { id: "Mana1", roll: 1 }, { lines: ["+5 to Dexterity"] }], families, 0.8);
  assert.deepEqual(kept, [{ family: families[0], tier: 1, roll: 0.2 }, { family: families[0], tier: 0, roll: 0.8 }, { text: "+5 to Dexterity" }]);
});

test("la build abierta sigue a su archivo cuando se mueve", () => {
  assert.equal(movedPath("Liga/Arcos/a.json", "Liga", "Vieja/Liga"), "Vieja/Liga/Arcos/a.json");
  assert.equal(movedPath("a.json", "a.json", "Liga/b.json"), "Liga/b.json");
  assert.equal(movedPath("Liga 2/a.json", "Liga", "X"), "Liga 2/a.json");
  assert.equal(movedPath(null, "Liga", "X"), null);
  assert.equal(nameOf("Liga/v1.5.json"), "v1.5");
  assert.equal(parentOf("a.json"), "");
});
