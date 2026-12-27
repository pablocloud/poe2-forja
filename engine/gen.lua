-- Build generator. Runs inside the Path of Building (PoE2) engine and uses its real
-- calculations to score every decision (skill, supports, ascendancy, passives, gear).
local dkjson = require "dkjson"
local M = {}

local m_log, m_max, m_min, m_floor = math.log, math.max, math.min, math.floor
local t_insert = table.insert

local spec, calc, S -- active passive spec, fast calculator, request
local function progress(pct, key, detail)
	if host_progress then host_progress(pct, key, detail or "") end
end

---------------------------------------------------------------- basics

-- Full recalculation through the normal frame, interface included.
local function refreshAll()
	build.buildFlag = true
	runCallback("OnFrame")
	calc = build.calcsTab:GetMiscCalculator()
	return build.calcsTab.mainOutput
end

-- Same numbers without drawing or filling the calculation screen: this runs hundreds of times.
local function refresh()
	local ct = build.calcsTab
	wipeGlobalCache()
	for _, node in pairs(build.spec.nodes) do node.finalModList = node.modList end
	ct.mainEnv = ct.calcs.buildOutput(build, "MAIN")
	if build.skillsTab:ReconcileSocketGroupWeaponSets(ct.mainEnv) then
		wipeGlobalCache()
		ct.mainEnv = ct.calcs.buildOutput(build, "MAIN")
	end
	ct.mainOutput = ct.mainEnv.player.output
	calc = ct.calcs.getMiscCalculator(build)
	return ct.mainOutput
end

local THEME = {
	poison = { stat = { "TotalPoisonDPS", "PoisonDPS" }, words = { "poison" } },
	bleed = { stat = { "TotalBleedDPS", "BleedDPS" }, words = { "bleed" } },
	ignite = { stat = { "TotalIgniteDPS", "IgniteDPS" }, words = { "ignite", "fire" } },
	fire = { hit = "Fire", words = { "fire", "ignite" } },
	cold = { hit = "Cold", words = { "cold", "freeze", "chill" } },
	lightning = { hit = "Lightning", words = { "lightning", "shock" } },
	physical = { hit = "Physical", words = { "physical", "bleed", "armour break" } },
	chaos = { hit = "Chaos", words = { "chaos", "withered", "poison" } },
	minion = { minion = true, words = { "minion", "companion", "undead" } },
}

-- Persistent minions: the calculator gives the damage of one of them, and Spirit decides how many there are.
-- Measured in fractions, so that Spirit is worth something before it is enough for one more minion.
local function minionCount(o)
	local group = build.skillsTab.socketGroupList[1]
	local n = group and group.gemList[1] and group.gemList[1].count or 1
	if S.minionSpirit and S.minionSpirit > 0 then n = m_max(0.05, n + (o.SpiritUnreserved or 0) / S.minionSpirit) end
	return n
end

local function themeDps(o)
	local total = o.CombinedDPS or 0
	local minion = (o.Minion and o.Minion.CombinedDPS or 0) * minionCount(o)
	local th = THEME[S.theme or ""]
	if not th then return total + minion end
	if th.minion then return minion + total * 0.05 end
	total = total + minion
	if th.stat then
		local dot = 0
		for _, k in ipairs(th.stat) do dot = m_max(dot, o[k] or 0) end
		return dot + 0.3 * m_max(total - dot, 0)
	end
	local all, mine = 0, 0
	for _, t in ipairs { "Physical", "Lightning", "Cold", "Fire", "Chaos" } do
		local v = o[t .. "HitAverage"] or 0
		all = all + v
		if t == th.hit then mine = v end
	end
	local share = all > 0 and mine / all or 0
	if all == 0 then share = 1 end -- pure damage over time skills
	return total * (0.3 + 0.7 * share)
end

-- How much a level 90 character should survive: total effective life and the biggest single hit.
-- Up to there defence is worth as much as damage; what goes beyond is worth little, so it goes to damage.
local DEFENCE = {
	damage = { ehp = 18000, hit = 3500, below = 0.8, above = 0.06 },
	balanced = { ehp = 32000, hit = 5000, below = 1, above = 0.1 },
	tanky = { ehp = 110000, hit = 9000, below = 1.2, above = 0.35 },
}

local function enough(value, target, d)
	local x = m_log((value + 1) / target)
	return x < 0 and d.below * x or d.above * x
end

local function score(o)
	local d = DEFENCE[S.focus] or DEFENCE.balanced
	local scale = (S.level / 90) ^ 2
	local s = m_log(themeDps(o) + 1) + 0.6 * enough(o.TotalEHP or 0, d.ehp * scale, d)
	local worst = math.huge
	for _, t in ipairs { "Physical", "Fire", "Cold", "Lightning" } do worst = m_min(worst, o[t .. "MaximumHitTaken"] or 0) end
	s = s + 0.5 * enough(worst, d.hit * scale, d)
	s = s + 0.05 * m_log((o.Life or 0) + (o.EnergyShield or 0) + 1)
	for _, r in ipairs { "FireResist", "ColdResist", "LightningResist" } do
		s = s - 0.012 * m_max(0, 75 - (o[r] or 0))
	end
	s = s - 0.0015 * m_max(0, 40 - (o.ChaosResist or 0))
	for _, a in ipairs { "Str", "Dex", "Int" } do
		local req, have = o["Req" .. a] or 0, o[a] or 0
		if req > have then s = s - 0.25 - 1.5 * (req - have) / req end
	end
	local spirit = o.SpiritUnreserved or 0
	if spirit < 0 and not S.minionSpirit then s = s - 1 + spirit / 50 end
	-- A build that is played with one button has to be able to keep pressing it
	local cost = o.ManaPerSecondCost or ((o.ManaCost or 0) * (o.Speed or 1))
	if cost > 0 then
		local gain = (o.ManaRegenRecovery or 0) + (o.ManaLeechGainRate or 0) + (o.ManaOnHitRate or 0)
		-- the mana pool and flasks cover part of it during a fight
		gain = m_max(1, gain + (o.Mana or 0) / 15)
		s = s - 0.6 * m_max(0, m_log(cost / gain))
	end
	local lifeCost = o.LifePerSecondCost or 0
	if lifeCost > 0 then
		local gain = (o.LifeRegenRecovery or 0) + (o.LifeLeechGainRate or 0)
		s = s - 0.7 * m_max(0, 1 - gain / lifeCost)
	end
	s = s + 0.5 * ((o.EffectiveMovementSpeedMod or 1) - 1)
	return s
end
M.score = score

---------------------------------------------------------------- items

local BUDGET = {
	{ level = 60, roll = 0.4, supports = 4, sockets = 1, gemQ = 0, jewels = 2, lineage = false },
	{ level = 74, roll = 0.55, supports = 5, sockets = 1, gemQ = 10, jewels = 4, lineage = false },
	{ level = 82, roll = 0.8, supports = 5, sockets = 1, gemQ = 20, jewels = 6, lineage = true },
}
local B

local function rollLine(line, roll)
	return (line:gsub("%((%-?[%d%.]+)%-(%-?[%d%.]+)%)", function(a, b)
		local lo, hi = tonumber(a), tonumber(b)
		local v = lo + (hi - lo) * roll
		if a:find("%.") or b:find("%.") then v = m_floor(v * 100 + 0.5) / 100 else v = m_floor(v + 0.5) end
		return tostring(v)
	end):gsub("%+%-", "-"))
end

local function modWeight(mod, tags)
	for i, key in ipairs(mod.weightKey) do
		if tags[key] then return mod.weightVal[i] end
	end
	return 0
end

local USELESS = { "light radius", "rarity of items", "thorns", "reduced attribute requirements", "experience", "gold found", "companion", "charm", "stun buildup", "presence" }
local function usefulMod(mod)
	local text = table.concat(mod, " "):lower()
	for _, w in ipairs(USELESS) do if text:find(w, 1, true) then return false end end
	if S.theme ~= "minion" and (text:find("minion", 1, true) or text:find("all[yi]")  and text:find("allies", 1, true)) then return false end
	return true
end

-- Best tier of every mod family that can roll on this base for the chosen budget.
local modPoolCache = {}
local function modPool(base, source)
	local cacheKey = (base.name or "") .. source .. base.type .. S.budget
	if modPoolCache[cacheKey] then return modPoolCache[cacheKey] end
	local fam = {}
	local maxLevel = m_min(B.level, S.level)
	for id, mod in pairs(data.itemMods[source]) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and mod.level <= maxLevel and modWeight(mod, base.tags) > 0 and usefulMod(mod) then
			local shape = ""
			for _, l in ipairs(mod) do shape = shape .. "|" .. l:gsub("%(?%-?[%d%.]+%-?[%d%.]*%)?", "#") end
			local key = mod.type .. mod.group .. shape
			local cur = fam[key]
			if not cur or mod.level > cur.level or (mod.level == cur.level and id > cur.id) then
				local lines = {}
				for _, l in ipairs(mod) do t_insert(lines, rollLine(l, B.roll)) end
				fam[key] = { id = id, type = mod.type, group = mod.group, level = mod.level, lines = lines, ranges = { unpack(mod) }, key = key }
			end
		end
	end
	local out = {}
	for _, m in pairs(fam) do t_insert(out, m) end
	table.sort(out, function(a, b) return a.key < b.key end)
	modPoolCache[cacheKey] = out
	return out
end

local function makeItem(base, mods, extra)
	local lines = { "Rarity: RARE", "PoE2 Forja", base.name }
	if base.type == "Flask" or base.type == "Charm" then lines = { "Rarity: MAGIC", base.name } end
	if base.weapon or base.armour or base.type == "Flask" then t_insert(lines, "Quality: 20") end
	extra = extra or {}
	if extra.runes and #extra.runes > 0 then
		local s = {}
		for _ = 1, #extra.runes do t_insert(s, "S") end
		t_insert(lines, "Sockets: " .. table.concat(s, " "))
		for _, r in ipairs(extra.runes) do t_insert(lines, "Rune: " .. r.name) end
	end
	local enchants = {}
	if extra.anoint then t_insert(enchants, "{enchant}Allocates " .. extra.anoint) end
	for _, r in ipairs(extra.runes or {}) do
		for _, l in ipairs(r.lines) do
			if not l:find("^Bonded:") then t_insert(enchants, "{enchant}{rune}" .. rollLine(l, 0.5)) end
		end
	end
	local implicit = {}
	for l in (base.implicit or ""):gmatch("[^\n]+") do t_insert(implicit, rollLine(l, 0.5)) end
	t_insert(lines, "Implicits: " .. (#enchants + #implicit))
	for _, l in ipairs(enchants) do t_insert(lines, l) end
	for _, l in ipairs(implicit) do t_insert(lines, l) end
	for _, m in ipairs(mods or {}) do
		for _, l in ipairs(m.lines) do t_insert(lines, l) end
	end
	local ok, item = pcall(function()
		local it = new("Item"):Item(table.concat(lines, "\n"))
		if it.base then it:BuildModList() return it end
	end)
	if ok then return item end
end

local function reqOk(base)
	return (base.req and base.req.level or 0) <= S.level
end

local function usableBase(b)
	return not b.hidden and not b.name:find("^Rune[fm]") and not b.name:find("^Golden ") and not b.name:find("^Enriched ") and reqOk(b)
end

local function trial(slot, item, extra)
	local o = calc({ repSlotName = slot, repItem = item, addNodes = extra }, false)
	return score(o), o
end

local function equip(slot, item)
	local it = build.itemsTab
	local old = it.slots[slot].selItemId
	it:AddItem(item, true)
	it.slots[slot]:SetSelItemId(item.id)
	it:PopulateSlots()
	refresh()
	if old and old ~= 0 and old ~= item.id and it.items[old] then
		it:DeleteItem(it.items[old], true)
		refresh()
	end
end

local function equipped(slot)
	local s = build.itemsTab.slots[slot]
	return s and build.itemsTab.items[s.selItemId]
end

M.picks = {}

-- Craft a rare: greedy choice of 3 prefixes and 3 suffixes measured with real calculations.
local function craft(slot, base, source, nPre, nSuf)
	local pool = modPool(base, source or "Item")
	local chosen, used = {}, {}
	local left = { Prefix = nPre or 3, Suffix = nSuf or 3 }
	local empty = makeItem(base, {})
	if not empty then return nil, -1e9 end
	local cur = trial(slot, empty)
	local cands = pool
	for round = 1, (nPre or 3) + (nSuf or 3) do
		local best, bestS
		local scored = {}
		for _, m in ipairs(cands) do
			if left[m.type] > 0 and not used[m.group] then
				chosen[#chosen + 1] = m
				local item = makeItem(base, chosen)
				chosen[#chosen] = nil
				if item then
					local s = trial(slot, item)
					t_insert(scored, { m = m, s = s })
					if not bestS or s > bestS then best, bestS = m, s end
				end
			end
		end
		if not best or bestS <= cur + 1e-4 then break end
		if round == 1 then -- keep only mods that matter for the next rounds
			table.sort(scored, function(a, b) return a.s > b.s end)
			local keep, n = {}, { Prefix = 0, Suffix = 0 }
			for _, e in ipairs(scored) do
				if n[e.m.type] < 7 and e.s > cur + 1e-4 then n[e.m.type] = n[e.m.type] + 1 t_insert(keep, e.m) end
			end
			cands = keep
		end
		t_insert(chosen, best)
		used[best.group] = true
		left[best.type] = left[best.type] - 1
		cur = bestS
	end
	return makeItem(base, chosen), cur, chosen
end

local SLOT_TYPES = {
	["Helmet"] = { "Helmet" }, ["Body Armour"] = { "Body Armour" }, ["Gloves"] = { "Gloves" }, ["Boots"] = { "Boots" },
	["Amulet"] = { "Amulet" }, ["Ring 1"] = { "Ring" }, ["Ring 2"] = { "Ring" }, ["Belt"] = { "Belt" },
}
local TWO_HAND = { ["Bow"] = true, ["Crossbow"] = true, ["Quarterstaff"] = true, ["Staff"] = true, ["Two Hand Sword"] = true, ["Two Hand Axe"] = true, ["Two Hand Mace"] = true, ["Talisman"] = true }

local function isShield(t) return t == "Tower Shield" or t == "Targe" or t == "Crest Shield" or t == "Shield" end

local function slotTypes(slot)
	if slot == "Weapon 1" then return S.weaponType and { S.weaponType } or {} end
	if slot == "Weapon 2" then
		if S.weaponType == "Bow" then return { "Quiver" } end
		if not S.weaponType or TWO_HAND[S.weaponType] then return {} end
		return { "Tower Shield", "Targe", "Crest Shield", "Buckler", "Focus" }
	end
	return SLOT_TYPES[slot] or {}
end

local basesByType
local function topBases(slot, n)
	if not basesByType then
		basesByType = {}
		for _, b in pairs(data.itemBases) do
			basesByType[b.type] = basesByType[b.type] or {}
			t_insert(basesByType[b.type], b)
		end
		for _, l in pairs(basesByType) do table.sort(l, function(a, b)
			local x, y = a.req and a.req.level or 0, b.req and b.req.level or 0
			if x ~= y then return x > y end
			if a.name ~= b.name then return a.name < b.name end
			return (a.implicit or "") < (b.implicit or "")
		end) end
	end
	local out = {}
	for _, t in ipairs(slotTypes(slot)) do
		for _, b in ipairs(basesByType[t] or {}) do
			if usableBase(b) then
				local item = makeItem(b, {})
				if item and build.itemsTab:IsItemValidForSlot(item, slot) then
					local s = trial(slot, item)
					t_insert(out, { base = b, s = s })
				end
			end
		end
	end
	table.sort(out, function(a, b) if a.s ~= b.s then return a.s > b.s end return a.base.name < b.base.name end)
	local res = {}
	for i = 1, m_min(n, #out) do res[i] = out[i].base end
	return res
end

local function pickRunes(slot, item, base, mods, anoint)
	local n = m_max(0, (base.socketLimit or 0) - 2) * B.sockets
	if n == 0 or (not base.weapon and not base.armour) then return item, trial(slot, item), {} end
	local ok, valid = pcall(function() return build.itemsTab:GetValidRunesForItem(item) end)
	if not ok then return item, trial(slot, item), {} end
	local runes, cur, count = {}, trial(slot, item), {}
	for _ = 1, n do
		local best, bestS, bestItem
		for _, r in ipairs(valid) do
			local limit = r.limit or 9
			if r.name ~= "None" and (r.levelReq or 0) <= m_min(S.level, B.level) and (count[r.name] or 0) < limit
				and (S.budget == 3 or r.type == "Rune" and (r.name:find("^%a+ Rune$") or r.name:find("^Lesser %a+ Rune$") or r.name:find("^Greater %a+ Rune$"))) then
				runes[#runes + 1] = r
				local it = makeItem(base, mods, { runes = runes, anoint = anoint })
				runes[#runes] = nil
				if it then
					local s = trial(slot, it)
					if not bestS or s > bestS then best, bestS, bestItem = r, s, it end
				end
			end
		end
		if not best or bestS <= cur then break end
		t_insert(runes, best) count[best.name] = (count[best.name] or 0) + 1
		cur, item = bestS, bestItem
	end
	return item, cur, runes
end

local function gearSlots()
	local l = {}
	if S.weaponType then
		t_insert(l, "Weapon 1")
		if #slotTypes("Weapon 2") > 0 then t_insert(l, "Weapon 2") end
	end
	for _, s in ipairs { "Body Armour", "Helmet", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt" } do t_insert(l, s) end
	return l
end

local function gearSlot(slot, nBases)
	local bestItem, bestS, bestBase, bestMods, bestRunes
	local pick = M.picks[slot]
	local bases = nBases == 0 and pick and pick.base and { pick.base } or topBases(slot, m_max(1, nBases))
	for _, base in ipairs(bases) do
		local item, _, mods = craft(slot, base)
		if item then
			local it2, s2, runes = pickRunes(slot, item, base, mods)
			if not bestS or s2 > bestS then bestItem, bestS, bestBase, bestMods, bestRunes = it2, s2, base, mods, runes end
		end
	end
	if not bestItem then return end
	local prev = equipped(slot)
	if prev and M.picks[slot] and bestS <= score(calc({}, false)) then return end
	M.picks[slot] = { base = bestBase, mods = bestMods, runes = bestRunes }
	equip(slot, bestItem)
end

local function gearPass(nBases, from, to)
	local slots = gearSlots()
	for i, slot in ipairs(slots) do
		progress(from + (to - from) * (i - 1) / #slots, "gear", slot)
		gearSlot(slot, nBases)
	end
end

---------------------------------------------------------------- uniques

local function uniqueTrials(slot)
	local types, out = {}, {}
	for _, t in ipairs(slotTypes(slot)) do types[t] = true end
	local base = score(calc({}, false))
	for _, u in pairs(main.uniqueDB.list) do
		if u.base and types[u.base.type] and usableBase(u.base) and (u.requirements and u.requirements.level or 0) <= S.level
			and not (u.source or ""):find("[Nn]o longer") and build.itemsTab:IsItemValidForSlot(u, slot) then
			local ok, s = pcall(trial, slot, u)
			if ok and s == s then t_insert(out, { item = u, gain = s - base }) end
		end
	end
	table.sort(out, function(a, b) if a.gain ~= b.gain then return a.gain > b.gain end return a.item.name < b.item.name end)
	return out
end

local function uniquePass(maxUniques)
	local count = 0
	local used = {}
	while count < maxUniques do
		local best, bestSlot
		for _, slot in ipairs(gearSlots()) do
			if not used[slot] then
				local t = uniqueTrials(slot)[1]
				if t and t.gain > 0.05 and (not best or t.gain > best.gain) then best, bestSlot = t, slot end
			end
		end
		if not best then break end
		local copy = new("Item"):Item(best.item:BuildRaw())
		copy:BuildModList()
		M.picks[bestSlot] = { unique = best.item.name, gain = best.gain }
		used[bestSlot] = true
		equip(bestSlot, copy)
		count = count + 1
	end
end

---------------------------------------------------------------- skills

local function gemLevelFor()
	-- Highest uncut gem a character of this level can use
	local levels = data.skills.PoisonBurstArrowPlayer.levels
	local best = 1
	for i = 1, S.budget == 3 and 20 or 19 do
		if levels[i] and (levels[i].levelRequirement or 0) <= S.level then best = i end
	end
	return best
end

-- A tier N skill gem is cut from an uncut gem of level N or higher.
local function unlocked(gem)
	return (gem.Tier or 0) <= gemLevelFor()
end

-- Support tiers become available through the campaign (approximate levels).
local function supportUnlocked(gem)
	local t = gem.Tier or 0
	local need = ({ 1, 20, 40, 55, 65 })[t] or (t == 0 and 65 or 1)
	return S.level >= need
end

local function supportSockets()
	if S.level < 30 then return 2 elseif S.level < 60 then return m_min(3, B.supports) end
	return B.supports
end

local function gemInstance(gem, level, quality)
	return { nameSpec = gem.name, gemId = gem.id, skillId = gem.grantedEffectId, level = level or 1, quality = quality or 0, enabled = true, enableGlobal1 = true, enableGlobal2 = true, count = 1, corrupted = false, statSet = {}, statSetCalcs = {} }
end

local function addGroup(gems, label)
	local g = { label = label or "", enabled = true, gemList = gems, mainActiveSkill = 1, mainActiveSkillCalcs = 1, includeInFullDPS = false }
	t_insert(build.skillsTab.socketGroupList, g)
	build.skillsTab:ProcessSocketGroup(g)
	return g
end

local function removeGroup(g)
	for i, x in ipairs(build.skillsTab.socketGroupList) do
		if x == g then table.remove(build.skillsTab.socketGroupList, i) break end
	end
end

-- Highest level of a secondary gem whose attributes the character already has
local function fittingLevel(gem)
	local o = build.calcsTab.mainOutput
	local gi = gemInstance(gem, gemLevelFor(), 0)
	local g = { label = "", enabled = true, gemList = { gi }, mainActiveSkill = 1, mainActiveSkillCalcs = 1 }
	for level = gi.level, 1, -1 do
		gi.level = level
		build.skillsTab:ProcessSocketGroup(g)
		local ok = true
		for _, a in ipairs { "Str", "Dex", "Int" } do
			local need = gi["req" .. a] or 0
			if need > (o[a] or 0) and need > (o["Req" .. a] or 0) then ok = false end
		end
		if ok then return level end
	end
	return 1
end

local function weaponList(gem)
	local wr = gem.weaponRequirements
	local e = gem.grantedEffect
	local out = {}
	if e.weaponTypes then
		for t in pairs(e.weaponTypes) do t_insert(out, t) end
	elseif wr and wr ~= "" then
		for t in wr:gmatch("[^,]+") do t_insert(out, (t:gsub("^%s+", ""):gsub("%s+$", ""))) end
	end
	table.sort(out)
	return out
end

local MARTIAL = { "Bow", "Crossbow", "Spear", "Quarterstaff", "One Hand Mace", "Two Hand Mace", "One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "Dagger", "Claw", "Flail", "Talisman" }

local function skillWeapons(gem)
	local l, out = weaponList(gem), {}
	local isAttack = gem.grantedEffect.skillTypes[SkillType.Attack]
	for _, t in ipairs(l) do
		if t == "Any Martial Weapon" then for _, m in ipairs(MARTIAL) do t_insert(out, m) end end
		if data.weaponTypeInfo[t] and t ~= "None" then t_insert(out, t) end
	end
	if #l == 0 and not isAttack then out = { "Wand", "Staff" } end
	if #l == 0 and isAttack then out = MARTIAL end
	if S.weapon then
		for _, t in ipairs(out) do if t == S.weapon then return { t } end end
		return {}
	end
	return out
end

local CLASS_WEAPONS = {
	Ranger = { "Bow" }, Huntress = { "Spear" }, Warrior = { "Two Hand Mace", "One Hand Mace" }, Mercenary = { "Crossbow" },
	Monk = { "Quarterstaff" }, Witch = { "Wand", "Staff" }, Sorceress = { "Staff", "Wand" }, Druid = { "Talisman", "Staff" },
	Duelist = { "Two Hand Sword", "One Hand Sword", "Two Hand Axe", "One Hand Axe" }, Shadow = { "Dagger", "Claw" },
}

local HARD_COMBO = { "Payoff", "Detonator", "Conditional", "Trigger", "Travel", "Warcry", "Curse", "Mark", "Meta", "Totem", "Trap", "Sustained" }

local function hasTag(gem, tag)
	return ((", " .. (gem.tagString or "") .. ","):find(", " .. tag .. ",", 1, true)) ~= nil
end

-- Skills that can carry a build by themselves.
local function mainSkillCandidates()
	local prefer = {}
	for _, w in ipairs(CLASS_WEAPONS[S.class] or {}) do prefer[w] = true end
	local out = {}
	for _, gem in pairs(data.gems) do
		local e = gem.grantedEffect
		if not e.support and not e.hidden and (gem.Tier or 0) > 0 and unlocked(gem) then
			local persistent = hasTag(gem, "Persistent")
			local minion = gem.gemType == "Minion" or hasTag(gem, "Minion")
			local okType = S.theme == "minion" and minion or S.theme ~= "minion" and (not persistent and not minion and gem.gemType ~= "Buff" and gem.gemType ~= "Warcry" and gem.gemType ~= "Totem")
			if okType then
				local w = skillWeapons(gem)
				local pick
				for _, t in ipairs(w) do if prefer[t] then pick = pick or t end end
				if S.weapon then pick = w[1] end
				if #w == 0 and not S.weapon and minion then pick = "Sceptre" end
				if minion and not S.weapon then pick = "Sceptre" end
				if pick then t_insert(out, { gem = gem, weapon = pick }) end
			end
		end
	end
	table.sort(out, function(a, b) return a.gem.id < b.gem.id end)
	return out
end

local function comfort(gem, o)
	-- Preference for skills that work alone, clear packs and have no cooldown
	local k = 0
	if hasTag(gem, "AoE") then k = k + 0.35 end
	if hasTag(gem, "Chaining") then k = k + 0.1 end
	if hasTag(gem, "Projectile") then k = k + 0.1 end
	-- Skills whose own description is about the requested theme
	local th = THEME[S.theme or ""]
	if th and not th.minion and (gem.grantedEffect.description or ""):lower():find(th.words[1], 1, true) then k = k + 0.7 end
	local desc = (gem.grantedEffect.description or ""):lower()
	if desc:find("corpse", 1, true) then k = k - 1.8 end
	if desc:find("under the cull", 1, true) then k = k - 1.5 end
	if S.theme == "minion" then
		if not hasTag(gem, "Persistent") then k = k - 1.5 end
		if gem.name:find("Mount") then k = k - 3 end
	end
	if not S.oneSkill and (o.Cooldown or 0) > 0 then k = k - 0.6 end
	if S.oneSkill then
		for _, t in ipairs(HARD_COMBO) do if hasTag(gem, t) then k = k - 0.9 end end
		-- Placed objects with a limit, detonations and skills that consume a setup are not "press one button"
		local st = gem.grantedEffect.skillTypes
		if st[SkillType.Limit] then k = k - 0.7 end
		if st[SkillType.HasUsageCondition] then k = k - 2 end
		if st[SkillType.ConsumesCharges] then k = k - 0.5 end
		if st[SkillType.ObjectDurability] then k = k - 0.5 end
		if hasTag(gem, "Channelling") then k = k - 0.25 end
		if (o.Cooldown or 0) > 0 then k = k - 0.9 end
	end
	return k
end

local STARTER_MODS = {
	attack = { "150% increased Physical Damage", "Adds 25 to 45 Physical Damage", "+4 to Level of all Attack Skills", "15% increased Attack Speed" },
	spell = { "+4 to Level of all Spell Skills", "80% increased Spell Damage", "20% increased Cast Speed" },
	minion = { "+4 to Level of all Minion Skills" },
}

local function starterWeapon(wtype, gem)
	S.weaponType = wtype
	for _, slot in ipairs { "Weapon 1", "Weapon 2" } do
		local old = equipped(slot)
		if old then build.itemsTab.slots[slot]:SetSelItemId(0) build.itemsTab:DeleteItem(old, true) end
	end
	if not wtype then return end
	local best
	for _, b in pairs(data.itemBases) do
		if b.type == wtype and usableBase(b) then
			local l = b.req and b.req.level or 0
			local bl = best and best.req and best.req.level or 0
			if not best or l > bl or (l == bl and b.name < best.name) then best = b end
		end
	end
	local kind = gem.grantedEffect.skillTypes[SkillType.Attack] and "attack" or (gem.gemType == "Minion" and "minion" or "spell")
	local item = best and makeItem(best, { { lines = STARTER_MODS[kind] } })
	if item then
		build.itemsTab:AddItem(item, true)
		build.itemsTab.slots["Weapon 1"]:SetSelItemId(item.id)
	end
end

local supportList
local function supports()
	if supportList then return supportList end
	supportList = {}
	for _, g in pairs(data.gems) do
		local e = g.grantedEffect
		if e.support and not e.hidden then
			local lineage = hasTag(g, "Lineage")
			if (not lineage or B.lineage) and supportUnlocked(g) then t_insert(supportList, g) end
		end
	end
	table.sort(supportList, function(a, b) return a.id < b.id end)
	return supportList
end

local function families(gem)
	local f = gem.gemFamily
	local out = {}
	for x in (f or gem.name):gmatch("[^,]+") do out[x:gsub("^%s+", "")] = true end
	for _, x in ipairs(gem.grantedEffect.gemFamily or {}) do out[x] = true end
	return out
end

local function clash(gem, group)
	local f = families(gem)
	for _, g in ipairs(group.gemList) do
		if g.gemData and g.gemData.grantedEffect.support then
			for k in pairs(families(g.gemData)) do if f[k] then return true end end
		end
	end
end

local function compatible(sup)
	for _, sk in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
		if sk == build.calcsTab.mainEnv.player.mainSkill then
			return calcLib.canGrantedEffectSupportActiveSkill(sup.grantedEffect, sk)
		end
	end
	return true
end

-- With one button, supports that need another action to work are not useful.
local function supportFits(g)
	if not S.oneSkill then return true end
	local d = (g.grantedEffect.description or ""):lower()
	if d:find("cooldown") and not d:find("recover") then return false end
	return not (hasTag(g, "Payoff") or hasTag(g, "Totem") or hasTag(g, "Mark") or hasTag(g, "Curse") or hasTag(g, "Meta") or hasTag(g, "Warcry"))
end

local function socketSupports(group, n)
	-- drop previous supports
	for i = #group.gemList, 2, -1 do table.remove(group.gemList, i) end
	refresh()
	local cur = score(build.calcsTab.mainOutput)
	local cooldown = build.calcsTab.mainOutput.Cooldown or 0
	local pool
	local lineage = 0
	for slot = 1, n do
		local best, bestS
		local scored = {}
		for _, g in ipairs(pool or supports()) do
			if (pool or (compatible(g) and supportFits(g))) and not clash(g, group) and not (hasTag(g, "Lineage") and lineage >= 1) then
				t_insert(group.gemList, gemInstance(g))
				build.skillsTab:ProcessSocketGroup(group)
				local ok, o = pcall(calc, {}, false)
				table.remove(group.gemList)
				if ok then
					local s = score(o)
					if (o.Cooldown or 0) > 0 and cooldown == 0 then s = s - (S.oneSkill and 1.5 or 1) end
					if s == s then
						t_insert(scored, { g = g, s = s })
						if not bestS or s > bestS then best, bestS = g, s end
					end
				end
			end
		end
		if not best or bestS <= cur + 0.002 then break end
		if slot == 1 then
			table.sort(scored, function(a, b) return a.s > b.s end)
			pool = {}
			for i = 1, m_min(40, #scored) do pool[i] = scored[i].g end
		end
		if hasTag(best, "Lineage") then lineage = lineage + 1 end
		t_insert(group.gemList, gemInstance(best))
		build.skillsTab:ProcessSocketGroup(group)
		refresh()
		cur = score(build.calcsTab.mainOutput)
	end
	build.skillsTab:ProcessSocketGroup(group)
	refresh()
	return cur
end

local function setMain(gem, weapon)
	build.skillsTab.socketGroupList[1] = nil
	for i = #build.skillsTab.socketGroupList, 1, -1 do build.skillsTab.socketGroupList[i] = nil end
	starterWeapon(weapon, gem)
	local g = addGroup({ gemInstance(gem, gemLevelFor(), B.gemQ) }, "Main")
	build.mainSocketGroup = 1
	S.minionSpirit = nil
	local first = refresh()
	if hasTag(gem, "Persistent") and gem.grantedEffect.minionList then
		S.minionSpirit = (first.Spirit or 0) - (first.SpiritUnreserved or 0)
		if S.minionSpirit <= 0 then S.minionSpirit = nil end
	end
	-- Skills with several parts (arrow + poison burst...): optimise the part that carries the theme
	local e = gem.grantedEffect
	local best, bestV
	for i, set in ipairs(e.statSets or {}) do
		if i > 1 or #e.statSets > 1 then
			g.gemList[1].statSet = { [e.id] = i }
			refresh()
			local o = build.calcsTab.mainOutput
			local v = themeDps(o)
			if set.baseFlags and set.baseFlags.fakeHit and THEME[S.theme or ""] and THEME[S.theme].stat and (o[THEME[S.theme].stat[2]] or 0) > 0 then v = v * 3 end
			if not bestV or v > bestV then best, bestV = i, v end
		end
	end
	if best then
		g.gemList[1].statSet = { [e.id] = best }
		refresh()
	end
	return g
end

local function findGem(name)
	if not name then return end
	name = name:lower()
	for _, g in pairs(data.gems) do
		if not g.grantedEffect.support and g.name:lower() == name and (g.Tier or 0) > 0 then return g end
	end
	for _, g in pairs(data.gems) do
		if not g.grantedEffect.support and g.name:lower() == name then return g end
	end
end

local function chooseSkill()
	local forced = findGem(S.skill)
	if forced then
		local w = skillWeapons(forced)
		local pick
		for _, c in ipairs(CLASS_WEAPONS[S.class] or {}) do
			for _, t in ipairs(w) do if t == c then pick = pick or t end end
		end
		return { { gem = forced, weapon = pick or w[1], s = 0 } }
	end
	local cands = mainSkillCandidates()
	local res = {}
	for i, c in ipairs(cands) do
		progress(4 + 14 * i / #cands, "skill", c.gem.name)
		local ok, err = pcall(function()
			setMain(c.gem, c.weapon)
			local o = build.calcsTab.mainOutput
			c.s = m_log(themeDps(o) + 1) + comfort(c.gem, o)
			c.dps = themeDps(o)
		end)
		if ok and c.dps and c.dps > 0 then t_insert(res, c) end
	end
	table.sort(res, function(a, b) return a.s > b.s end)
	-- second round: the best ones with three supports each
	local top = {}
	for i = 1, m_min(6, #res) do
		local c = res[i]
		progress(18 + i, "skill", c.gem.name)
		local g = setMain(c.gem, c.weapon)
		socketSupports(g, m_min(3, supportSockets()))
		local o = build.calcsTab.mainOutput
		c.dps = themeDps(o)
		c.comfort = comfort(c.gem, o)
		c.s = m_log(c.dps + 1) + c.comfort
		t_insert(top, c)
	end
	table.sort(top, function(a, b) return a.s > b.s end)
	return top
end

local THEME_BUFFS = {
	poison = { "Herald of Plague", "Withering Presence" }, chaos = { "Withering Presence" }, bleed = { "Herald of Blood" },
	physical = { "Herald of Blood" }, fire = { "Herald of Ash" }, ignite = { "Herald of Ash" }, cold = { "Herald of Ice" }, lightning = { "Herald of Thunder" },
}

-- Persistent minions: summon as many as the free Spirit allows
local function fillMinions(group)
	local gi = group.gemList[1]
	if not S.minionSpirit then return end
	gi.count = 1
	refresh()
	for n = 2, 20 do
		gi.count = n
		local o = refresh()
		if (o.SpiritUnreserved or 0) < 0 then gi.count = n - 1 refresh() break end
	end
end

-- Curses and marks. Pressed by hand on bosses, or as an aura with Blasphemy, which costs Spirit but no button.
local function addCurse()
	local curses, blasphemy = {}, nil
	for _, g in pairs(data.gems) do
		if (g.Tier or 0) > 0 and unlocked(g) and not g.grantedEffect.support then
			local st = g.grantedEffect.skillTypes
			if g.name == "Blasphemy" then blasphemy = g elseif hasTag(g, "Curse") or not S.oneSkill and st[SkillType.Mark] and g.name:find("Mark$") then t_insert(curses, g) end
		end
	end
	table.sort(curses, function(a, b) return a.id < b.id end)
	local before = score(calc({}, false))
	local best, bestS
	local function try(label, make, cost)
		local grp = addGroup(make(), label)
		local ok, o = pcall(calc, {}, false)
		removeGroup(grp)
		if not ok or (o.SpiritUnreserved or 0) < 0 and not S.minionSpirit then return end
		local s = score(o) - cost
		if s > before + 0.01 and (not bestS or s > bestS) then best, bestS = { label = label, make = make }, s end
	end
	for _, c in ipairs(curses) do
		local level, aura = fittingLevel(c), blasphemy and fittingLevel(blasphemy)
		if blasphemy and hasTag(c, "Curse") then try("Buff", function() return { gemInstance(blasphemy, aura, 0), gemInstance(c, level, 0) } end, 0) end
		-- one more button: only when it was not ruled out, and when it pays
		if not S.oneSkill then try("Curse", function() return { gemInstance(c, level, 0) } end, 0.04) end
	end
	if best then
		addGroup(best.make(), best.label)
		build.mainSocketGroup = 1
		refresh()
	end
end

-- Permanent buffs: they reserve Spirit and never have to be pressed.
local function addBuffs()
	-- started again every time: the best choice changes with the tree and the gear
	for i = #build.skillsTab.socketGroupList, 1, -1 do
		local g = build.skillsTab.socketGroupList[i]
		if g.label:find("^Buff") or g.label == "Curse" then table.remove(build.skillsTab.socketGroupList, i) end
	end
	refresh()
	local cands = {}
	for _, g in pairs(data.gems) do
		if not g.grantedEffect.support and hasTag(g, "Persistent") and (g.Tier or 0) > 0 and unlocked(g) and not hasTag(g, "Minion") and g.gemType ~= "Minion"
			and not hasTag(g, "Meta") and not hasTag(g, "Companion") then
			local fits = true
			local w = weaponList(g)
			if #w > 0 then
				fits = false
				for _, t in ipairs(w) do if t == S.weaponType or t == "Any Martial Weapon" and data.weaponTypeInfo[S.weaponType or ""] and data.weaponTypeInfo[S.weaponType].melee ~= nil then fits = true end end
			end
			if fits then t_insert(cands, g) end
		end
	end
	table.sort(cands, function(a, b) return a.id < b.id end)
	local added = {}
	for _ = 1, 4 do
		local cur = score(calc({}, false))
		local best, bestS
		for _, g in ipairs(cands) do
			if not added[g.id] then
				local grp = addGroup({ gemInstance(g, fittingLevel(g), 0) }, "Buff")
				local ok, o = pcall(calc, {}, false)
				removeGroup(grp)
				if ok and ((o.SpiritUnreserved or 0) >= 0 or S.minionSpirit) then
					local s = score(o)
					if s > cur + 0.004 and (not bestS or s > bestS) then best, bestS = g, s end
				end
			end
		end
		if not best then break end
		added[best.id] = true
		addGroup({ gemInstance(best, fittingLevel(best), 0) }, "Buff")
		build.mainSocketGroup = 1
		refresh()
	end
	addCurse()
	-- Useful buffs whose effect depends on the fight: the calculator leaves them out of the numbers
	local wanted = {}
	for _, n in ipairs(THEME_BUFFS[S.theme or ""] or {}) do t_insert(wanted, n) end
	local o = build.calcsTab.mainOutput
	if (o.Evasion or 0) > (o.Armour or 0) then t_insert(wanted, "Wind Dancer") t_insert(wanted, "Ghost Dance") else t_insert(wanted, "Magma Barrier") t_insert(wanted, "Scavenged Plating") end
	if (o.EnergyShield or 0) > 3000 then t_insert(wanted, "Convalescence") end
	if S.theme == "minion" then wanted = {} end
	for _, name in ipairs(wanted) do
		for _, g in ipairs(cands) do
			if g.name == name and not added[g.id] then
				local before = score(calc({}, false))
				local grp = addGroup({ gemInstance(g, fittingLevel(g), 0) }, "BuffExtra")
				refresh()
				local o2 = build.calcsTab.mainOutput
				if (o2.SpiritUnreserved or 0) < 0 or score(o2) < before - 0.02 then
					removeGroup(grp)
					refresh()
				else
					added[g.id] = true
				end
			end
		end
	end
end

---------------------------------------------------------------- passives

M.order = {}

local function neededAttribute()
	local o = build.calcsTab.mainOutput
	local worst, idx = 0, nil
	for i, a in ipairs { "Str", "Dex", "Int" } do
		local d = (o["Req" .. a] or 0) - (o[a] or 0)
		if d > worst then worst, idx = d, i end
	end
	if idx then return idx end
	local c = S.class
	if c == "Ranger" or c == "Huntress" or c == "Shadow" or c == "Mercenary" then return 2 end
	if c == "Witch" or c == "Sorceress" or c == "Monk" then return 3 end
	return 1
end

local function allocate(node)
	local before = {}
	for id in pairs(spec.allocNodes) do before[id] = true end
	spec.attributeIndex = neededAttribute()
	spec:AllocNode(node)
	local path = {}
	for id, n in pairs(spec.allocNodes) do
		if not before[id] then t_insert(path, n) end
	end
	-- from the tree towards the target, so the order can be followed while levelling
	table.sort(path, function(a, b) return a.id < b.id end)
	local placed, ordered = before, {}
	while #path > 0 do
		local moved
		for i, n in ipairs(path) do
			for _, l in ipairs(n.linked) do
				if placed[l.id] then moved = i break end
			end
			if moved then break end
		end
		moved = moved or 1
		local n = table.remove(path, moved)
		placed[n.id] = true
		t_insert(ordered, n)
	end
	for _, n in ipairs(ordered) do
		if not n.ascendancyName then t_insert(M.order, n.id) end
	end
	return ordered
end

local QUEST_CHOICE = { [22820] = 1, [61963] = 1, [52660] = 3, [64768] = 2, [7855] = 2, [30762] = 2, [61559] = 2 }

-- Level at which each act is normally finished; the icon of the reward says its act
local QUEST_LEVEL = { a1 = 16, a2 = 33, a3 = 46, a4 = 54, a5 = 61 }

local function allocQuests()
	for id, node in pairs(spec.nodes) do
		local act = node.isQuestReward and (node.icon or ""):match("bonusicons/(a%d)")
		if node.isQuestReward and S.level >= (QUEST_LEVEL[act or ""] or 65) then
			if node.isMultipleChoiceVariant then
				local pick = node.options[QUEST_CHOICE[id] or 1] or node.options[1]
				spec:SwitchVariantNode(id, pick.effectId)
				node = spec.nodes[id]
			end
			node.alloc = true
			node.allocMode = 0
			spec.allocNodes[id] = node
		end
	end
	spec:BuildAllDependsAndPaths()
end

local function pointsUsed()
	local used, asc = spec:CountAllocNodes()
	return used, asc
end

local function maxPoints()
	local q = 0
	for _, a in ipairs(build.acts) do if S.level >= a.level then q = a.questPoints end end
	return S.level - 1 + q
end

local function pathSet(node)
	local set, n = {}, 0
	for _, p in ipairs(node.path) do
		if not p.alloc then set[p] = true n = n + 1 end
	end
	return set, n
end

local function treeCandidates(maxDist)
	local out = {}
	for _, node in pairs(spec.nodes) do
		if not node.alloc and node.path and #node.path > 0 and not node.ascendancyName and not node.isQuestReward and not node.isOnlyWeaponSet then
			local d = node.pathDist or 99
			if (node.type == "Notable" or node.type == "Keystone") and d <= maxDist or node.type == "Normal" and d <= 2 and not node.isAttribute then
				t_insert(out, node)
			end
		end
	end
	table.sort(out, function(a, b) return a.id < b.id end)
	return out
end

-- Greedy growth by value per point. Values only drift slowly between steps, so each step
-- re-measures the most promising candidates and those whose path changed ("lazy greedy").
local function growTree(target, from, to)
	local start = pointsUsed()
	local known = {}
	local steps = 0
	while true do
		local used = pointsUsed()
		if used >= target then break end
		progress(from + (to - from) * (used - start) / m_max(1, target - start), "tree", used .. " / " .. target)
		local cur = score(calc({}, false))
		steps = steps + 1
		if steps % 12 == 0 then known = {} end
		local best, bestV
		for _, maxDist in ipairs { 8, 14 } do
			local list = {}
			for _, node in ipairs(treeCandidates(maxDist)) do
				local k = known[node.id]
				local fresh = not k or k.dist ~= node.pathDist
				t_insert(list, { node = node, v = fresh and 1e9 or k.v })
			end
			table.sort(list, function(a, b) if a.v ~= b.v then return a.v > b.v end return a.node.id < b.node.id end)
			for i, c in ipairs(list) do
				if bestV and i > 12 and c.v < bestV then break end
				local set, n = pathSet(c.node)
				if n > 0 and used + n <= target then
					local ok, o = pcall(calc, { addNodes = set }, false)
					local v = ok and (score(o) - cur) / n or -1
					if v ~= v then v = -1 end
					known[c.node.id] = { v = v, dist = c.node.pathDist }
					if not bestV or v > bestV then best, bestV = c.node, v end
				end
			end
			if best and bestV > 0.001 then break end
		end
		if not best or bestV <= 0 then break end
		allocate(best)
		refresh()
	end
end

-- Remove the weakest branches and let the tree grow again where it pays more.
-- Small cuts first; when they stop paying, bigger ones get out of a shape that small ones cannot leave.
local CUTS = { 10, 20, 35 }

local function pruneTree(rounds, from, to)
	local cut = 1
	for r = 1, rounds do
		progress(from + (to - from) * (r - 1) / rounds, "prune", "")
		local cur = score(calc({}, false))
		local before = { nodes = {}, order = copyTable(M.order) }
		for id in pairs(spec.allocNodes) do before.nodes[id] = true end
		local total = pointsUsed()
		local worst = {}
		for id, node in pairs(spec.allocNodes) do
			if (node.type == "Notable" or node.type == "Normal" or node.type == "Keystone") and not node.ascendancyName and not node.isQuestReward and node.depends then
				local set, n = {}, 0
				for _, d in ipairs(node.depends) do set[d] = true n = n + 1 end
				if n > 0 and n <= 9 then
					local ok, o = pcall(calc, { removeNodes = set }, false)
					if ok then t_insert(worst, { node = node, v = (cur - score(o)) / n, n = n, id = id }) end
				end
			end
		end
		table.sort(worst, function(a, b) if a.v ~= b.v then return a.v < b.v end return a.id < b.id end)
		local undo = spec:CreateUndoState()
		local removed = 0
		for _, w in ipairs(worst) do
			if removed >= CUTS[cut] then break end
			if spec.allocNodes[w.id] and #spec.allocNodes[w.id].depends <= 9 then
				local n0 = pointsUsed()
				spec:DeallocNode(spec.allocNodes[w.id])
				removed = removed + n0 - pointsUsed()
			end
		end
		local keep = {}
		for _, id in ipairs(M.order) do if spec.allocNodes[id] then t_insert(keep, id) end end
		M.order = keep
		refresh()
		growTree(total, from, from)
		if score(calc({}, false)) <= cur + 0.002 then
			spec:RestoreUndoState(undo)
			M.order = before.order
			spec = build.spec
			refresh()
			cut = cut + 1
			if cut > #CUTS then break end
		end
	end
end

local function ascTextValue(node)
	-- Small nudge for effects the calculator cannot see, when they mention the theme
	local th = THEME[S.theme or ""]
	if not th then return 0 end
	local v = 0
	for _, l in ipairs(node.sd or {}) do
		for _, w in ipairs(th.words) do if l:lower():find(w, 1, true) then v = 0.03 end end
	end
	return v
end

local function ascMax()
	if S.level < 25 then return 0 elseif S.level < 45 then return 2 elseif S.level < 60 then return 4 elseif S.level < 70 then return 6 end
	return 8
end

local function growAscendancy()
	local maxP = ascMax()
	while true do
		local _, used = pointsUsed()
		if used >= maxP then break end
		local cur = score(calc({}, false))
		local best, bestV
		for _, node in pairs(spec.nodes) do
			if node.ascendancyName == spec.curAscendClassName and not node.alloc and node.path and #node.path > 0 and node.type == "Notable"
				and not node.isMultipleChoiceOption and not node.isMultipleChoice then
				local set, n = pathSet(node)
				if n > 0 and used + n <= maxP then
					local ok, o = pcall(calc, { addNodes = set }, false)
					local v = ok and (score(o) - cur) or 0
					if node.isMultipleChoiceVariant then v = -0.01 end
					for p in pairs(set) do v = v + ascTextValue(p) end
					v = v / n
					if not bestV or v > bestV or (v == bestV and node.id < best.id) then best, bestV = node, v end
				end
			end
		end
		if not best or bestV < -0.05 then break end
		allocate(best)
		refresh()
	end
end

---------------------------------------------------------------- jewels and anoint

local JEWELS = { "Emerald", "Ruby", "Sapphire" }

local function placeJewels(maxCount, from, to)
	for k = 1, maxCount do
		progress(from + (to - from) * (k - 1) / maxCount, "jewels", "")
		local best
		for id, node in pairs(spec.nodes) do
			if node.type == "Socket" and not node.alloc and node.path and #node.path > 0 and build.itemsTab.sockets[id] and not node.sinister
				and not node.charmSocket and not node.ascendancyName and (not best or node.pathDist < best.pathDist or node.pathDist == best.pathDist and id < best.id) then best = node end
		end
		if not best or best.pathDist > 5 then break end
		allocate(best)
		refresh()
		local slot = "Jewel " .. best.id
		local bi, bs, bm, bb
		for _, name in ipairs(JEWELS) do
			local base = data.itemBasesByName and data.itemBasesByName[name] and data.itemBasesByName[name][1]
			if base then
				local item, s, mods = craft(slot, base, "Jewel", 2, 2)
				if item and (not bs or s > bs) then bi, bs, bm, bb = item, s, mods, base end
			end
		end
		if bi then
			equip(slot, bi)
			M.picks[slot] = { base = bb, mods = bm }
		end
	end
end

local function anoint()
	local pick = M.picks["Amulet"]
	if not pick or pick.unique or S.budget < 2 then return end
	local cur, best, bestS = score(calc({}, false)), nil, nil
	for _, node in pairs(spec.nodes) do
		if node.type == "Notable" and not node.alloc and not node.ascendancyName and node.recipe and #node.recipe > 0 then
			local ok, o = pcall(calc, { addNodes = { [node] = true } }, false)
			local s = ok and score(o)
			if s and s == s and (not bestS or s > bestS) then best, bestS = node, s end
		end
	end
	if best and bestS > cur then
		local item = makeItem(pick.base, pick.mods, { anoint = best.dn })
		if item then
			pick.anoint = { name = best.dn, stats = best.sd, recipe = best.recipe }
			equip("Amulet", item)
		end
	end
end

---------------------------------------------------------------- flasks and charms

local function bestByLevel(kind, filter)
	local best
	for _, b in pairs(data.itemBases) do
		if b.type == kind and usableBase(b) and filter(b) then
			local l, bl = b.req and b.req.level or 0, best and best.req and best.req.level or -1
			if l > bl or (l == bl and b.name < best.name) then best = b end
		end
	end
	return best
end

-- The calculator gives these no value, so they are chosen by hand: how much they recover and how often they can be used.
local MAGIC_MODS = { Flask = { "FlaskIncreasedRecoveryAmount", "FlaskGainChargePerMinute" }, Charm = { "CharmGuardWhileActive", "FlaskChargesUsed" } }

local function magicMods(base)
	local out = {}
	for _, group in ipairs(MAGIC_MODS[base.type]) do
		for _, m in ipairs(modPool(base, base.type)) do if m.group == group then t_insert(out, m) break end end
	end
	return out
end

local FLASK_SLOTS = { "Flask 1", "Flask 2", "Charm 1", "Charm 2", "Charm 3" }

local function flasks()
	local function put(slot, b)
		if not b then return end
		local mods = magicMods(b)
		local item = makeItem(b, mods)
		if not item then return end
		pcall(equip, slot, item)
		M.picks[slot] = { base = b, mods = mods }
		return true
	end
	for _, d in ipairs { { "Flask 1", "Life" }, { "Flask 2", "Mana" } } do
		put(d[1], bestByLevel("Flask", function(b) return b.name:find(d[2] .. " Flask") ~= nil end))
	end
	local n = 1
	for _, want in ipairs { "Thawing", "Stone", "Staunching", "Silver" } do
		if n <= 2 and put("Charm " .. n, bestByLevel("Charm", function(b) return b.name:find(want) ~= nil end)) then n = n + 1 end
	end
end

---------------------------------------------------------------- class choice

local function ascendancies()
	local out = {}
	for cid, c in pairs(build.spec.tree.classes) do
		for aid, a in pairs(c.classes) do
			if aid ~= 0 and a.name ~= "Abyssal Lich" then t_insert(out, { class = c.name, classId = cid, name = a.name, id = aid }) end
		end
	end
	table.sort(out, function(a, b) return a.name < b.name end)
	return out
end

local WEAPON_CLASS = { Bow = "Ranger", Spear = "Huntress", Crossbow = "Mercenary", Quarterstaff = "Monk", Dagger = "Shadow", Claw = "Shadow",
	["Two Hand Mace"] = "Warrior", ["One Hand Mace"] = "Warrior", ["Two Hand Sword"] = "Duelist", ["One Hand Sword"] = "Duelist", ["Two Hand Axe"] = "Duelist", ["One Hand Axe"] = "Duelist",
	Wand = "Witch", Staff = "Sorceress", Talisman = "Druid", Sceptre = "Witch" }

local THEME_CLASS = { minion = "Witch", chaos = "Witch", poison = "Ranger", bleed = "Huntress", fire = "Sorceress", ignite = "Sorceress", cold = "Sorceress", lightning = "Sorceress", physical = "Warrior" }

local function chooseClass()
	local list = ascendancies()
	for _, a in ipairs(list) do if a.name == S.ascendancy then return a end end
	local class = S.class
	if not class then
		local gem = findGem(S.skill)
		local w = S.weapon or gem and weaponList(gem)[1]
		class = WEAPON_CLASS[w or ""] or THEME_CLASS[S.theme or ""] or (gem and "Sorceress") or "Ranger"
	end
	local th = THEME[S.theme or ""]
	local best, bestN
	for _, a in ipairs(list) do
		if a.class == class then
			local n = 0
			for _, node in pairs(build.spec.nodes) do
				if node.ascendancyName == a.name and th then
					for _, l in ipairs(node.sd or {}) do
						for _, w in ipairs(th.words) do if l:lower():find(w, 1, true) then n = n + 1 end end
					end
				end
			end
			if not bestN or n > bestN then best, bestN = a, n end
		end
	end
	return best
end

---------------------------------------------------------------- output

local function plain(s) return (tostring(s or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end

local function gemInfo(g)
	local d = g.gemData
	return { name = d and d.name or g.nameSpec, level = g.level, quality = g.quality, tags = d and d.tagString, desc = d and d.grantedEffect.description, tier = d and d.Tier,
		lineage = d and hasTag(d, "Lineage") or nil, count = (g.count or 1) > 1 and g.count or nil }
end

-- Numbers of the item itself, as the game shows them above its mods. The interface puts the words.
local function itemProps(it)
	local out, base = {}, it.base
	local function num(v) return m_floor(v * 100 + 0.5) / 100 end
	local function add(id, ...)
		local e = { id = id, values = { ... } }
		for i, v in ipairs(e.values) do if type(v) == "number" then e.values[i] = num(v) end end
		t_insert(out, e)
	end
	if (it.quality or 0) > 0 then add("quality", it.quality) end
	local w = base.weapon and it.weaponData and it.weaponData[1]
	if w then
		for _, d in ipairs { "Physical", "Fire", "Cold", "Lightning", "Chaos" } do
			if (w[d .. "Max"] or 0) > 0 then add(d, m_floor((w[d .. "Min"] or 0) + 0.5), m_floor(w[d .. "Max"] + 0.5)) end
		end
		if (w.CritChance or 0) > 0 then add("crit", w.CritChance) end
		if (w.AttackRate or 0) > 0 then add("speed", w.AttackRate) end
		if (w.ReloadTime or 0) > 0 then add("reload", w.ReloadTime) end
		if (w.TotalDPS or 0) > 0 then add("dps", m_floor(w.TotalDPS + 0.5)) end
	end
	local a = base.armour and it.armourData
	if a then
		if (a.BlockChance or 0) > 0 then add("block", a.BlockChance) end
		for _, d in ipairs { "Armour", "Evasion", "EnergyShield", "Ward" } do if (a[d] or 0) > 0 then add(d, m_floor(a[d] + 0.5)) end end
	end
	if (it.spiritValue or 0) > 0 then add("spirit", it.spiritValue) end
	local f = base.flask and it.flaskData
	if f then
		if (f.lifeTotal or 0) > 0 then add("life", m_floor(f.lifeTotal + 0.5), f.duration) end
		if (f.manaTotal or 0) > 0 then add("mana", m_floor(f.manaTotal + 0.5), f.duration) end
	end
	local c = base.charm and it.charmData
	if c then
		for _, l in ipairs(base.charm.buff or {}) do add("buff", l) end
		if (c.duration or 0) > 0 then add("lasts", c.duration) end
	end
	local charges = f or c
	if charges and charges.chargesMax then add("charges", charges.chargesUsed, charges.chargesMax) end
	local r = it.requirements or {}
	local need = { id = "requires", level = r.level or base.req and base.req.level or 0, str = r.strMod or r.str, dex = r.dexMod or r.dex, int = r.intMod or r.int }
	if need.level > 1 or (need.str or 0) + (need.dex or 0) + (need.int or 0) > 0 then t_insert(out, need) end
	return out
end

local function itemInfo(slot)
	local it, pick = equipped(slot), M.picks[slot]
	if not it then return end
	local out = { slot = slot, base = it.baseName, type = it.base.type, level = it.base.req and it.base.req.level, implicit = {}, mods = {}, runes = {}, edited = pick and pick.edited, props = itemProps(it) }
	if pick and pick.unique then
		out.unique = it.title or it.name
		for _, l in ipairs(it.implicitModLines) do if it:GetModLineVariantCount(l) > 0 then t_insert(out.implicit, plain(itemLib.formatModLine(l))) end end
		for _, l in ipairs(it.explicitModLines) do if it:GetModLineVariantCount(l) > 0 then t_insert(out.mods, { text = plain(itemLib.formatModLine(l)) }) end end
	else
		for l in (it.base.implicit or ""):gmatch("[^\n]+") do t_insert(out.implicit, l) end
		for i, m in ipairs(pick and pick.mods or {}) do
			t_insert(out.mods, { text = table.concat(m.lines, " / "), range = m.ranges and table.concat(m.ranges, " / "), type = m.type, priority = not pick.edited and i or nil })
		end
	end
	for _, r in ipairs(pick and pick.runes or {}) do
		local l = {}
		for _, x in ipairs(r.lines) do if not x:find("^Bonded:") then t_insert(l, x) end end
		t_insert(out.runes, { name = r.name, text = table.concat(l, " / ") })
	end
	if pick and pick.anoint then out.anoint = pick.anoint end
	return out
end

local STATS = { "CombinedDPS", "TotalDPS", "PoisonDPS", "TotalPoisonDPS", "BleedDPS", "IgniteDPS", "TotalDotDPS", "AverageDamage", "Speed", "CritChance", "TotalEHP", "Life", "EnergyShield", "Mana", "Spirit", "SpiritUnreserved",
	"Armour", "Evasion", "EvadeChance", "DeflectChance", "BlockChance", "FireResist", "ColdResist", "LightningResist", "ChaosResist", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt", "ManaCost", "ManaPerSecondCost", "ManaRegenRecovery",
	"EffectiveMovementSpeedMod", "PoisonChance", "PoisonStacksMax", "PoisonDuration", "PhysicalMaximumHitTaken", "FireMaximumHitTaken", "ColdMaximumHitTaken", "LightningMaximumHitTaken", "ChaosMaximumHitTaken" }

-- What the interface has to send back to go on editing this build another day.
local function session()
	local picks = {}
	for slot, p in pairs(M.picks) do
		if equipped(slot) then
			local runes = {}
			for _, r in ipairs(p.runes or {}) do t_insert(runes, { name = r.name, lines = { unpack(r.lines) } }) end
			picks[slot] = { base = p.base and p.base.id, unique = p.unique, mods = p.mods, runes = runes, anoint = p.anoint, edited = p.edited }
		end
	end
	return { picks = picks }
end

-- Rewards that let you choose: the interface shows them as a list
local function nodeOptions(n)
	if not n.isMultipleChoiceVariant or not n.options then return end
	local out = {}
	for _, o in ipairs(n.options) do
		t_insert(out, { id = o.effectId, name = o.dn or o.name, stats = o.sd or o.stats, on = o.effectId == n.variantEffectId or nil })
	end
	return out
end

local function jewelSockets()
	local out = {}
	for id, n in pairs(spec.allocNodes) do
		if n.type == "Socket" and build.itemsTab.sockets[id] then t_insert(out, id) end
	end
	table.sort(out)
	return out
end

local function result()
	local o = refreshAll()
	local stats = {}
	for _, k in ipairs(STATS) do if type(o[k]) == "number" and o[k] == o[k] and math.abs(o[k]) < 1e300 then stats[k] = o[k] end end
	-- every part of the main skill, so hit and burst can be read separately
	local main = build.skillsTab.socketGroupList[1].gemList[1]
	local e = main.gemData.grantedEffect
	local parts = {}
	if #(e.statSets or {}) > 1 then
		local keep = main.statSet
		for i, set in ipairs(e.statSets) do
			main.statSet = { [e.id] = i }
			local p = refresh()
			t_insert(parts, { label = set.label, hit = p.TotalDPS, dot = p.TotalDotDPS, total = p.CombinedDPS })
		end
		main.statSet = keep
		o = refresh()
	end
	stats.MinionDPS = o.Minion and o.Minion.CombinedDPS and o.Minion.CombinedDPS * (main.count or 1) or nil
	local r = { parts = parts, themeDps = themeDps(o), request = S, class = S.class, ascendancy = M.ascendancy, level = S.level, stats = stats, skills = {}, gear = {}, alternatives = M.alternatives, flasks = {}, session = session() }
	for _, g in ipairs(build.skillsTab.socketGroupList) do if g.label ~= "" and not g.source and gemInfo(g.gemList[1]).name ~= "" then
		local e = { label = g.label, gems = {} }
		for _, gi in ipairs(g.gemList) do t_insert(e.gems, gemInfo(gi)) end
		t_insert(r.skills, e)
	end end
	for _, slot in ipairs(gearSlots()) do
		local i = itemInfo(slot)
		if i then
			t_insert(r.gear, i)
			if not i.edited and not M.uniqueAlts[slot] then
				local u = uniqueTrials(slot)
				local list = {}
				for k = 1, 3 do
					if u[k] and u[k].gain > -0.15 and u[k].item.name ~= equipped(slot).name then t_insert(list, { name = plain(u[k].item.title or u[k].item.name), base = u[k].item.baseName, gain = u[k].gain }) end
				end
				M.uniqueAlts[slot] = list
			end
			i.uniqueAlternatives = not i.edited and M.uniqueAlts[slot] or nil
		end
	end
	for _, id in ipairs(jewelSockets()) do
		local i = itemInfo("Jewel " .. id) or { slot = "Jewel " .. id, empty = true }
		i.node = id
		t_insert(r.gear, i)
	end
	for _, slot in ipairs(FLASK_SLOTS) do r.flasks[#r.flasks + 1] = itemInfo(slot) end
	-- passives
	local alloc = {}
	for id, n in pairs(spec.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then
			t_insert(alloc, { id = id, name = n.dn, type = n.type, asc = n.ascendancyName, stats = n.sd, quest = n.isQuestReward or nil, attr = n.isAttribute or nil, icon = n.icon,
				granted = n.isFreeAllocate and not n.isQuestReward or nil, options = nodeOptions(n) })
		end
	end
	table.sort(alloc, function(a, b) return a.id < b.id end)
	local seen, order = {}, {}
	for _, id in ipairs(M.order) do if spec.allocNodes[id] and not seen[id] then seen[id] = true t_insert(order, id) end end
	local used, ascUsed = pointsUsed()
	r.tree = { alloc = alloc, order = order, used = used, max = maxPoints(), ascUsed = ascUsed, ascMax = ascMax(), version = spec.treeVersion }
	-- exports
	local export = require("Modules.BuildExportPoE2")
	build.buildName = S.name or (M.ascendancy .. " - " .. build.skillsTab.socketGroupList[1].gemList[1].nameSpec)
	r.name = build.buildName
	r.planner = export.Export(build, { name = build.buildName, author = "PoE2 Forja", description = S.text or "" }, {
		specIndex = build.treeTab.activeSpec, skillSetId = build.skillsTab.activeSkillSetId, itemSetId = build.itemsTab.activeItemSetId })
	r.xml = build:SaveDB("code")
	return r
end

---------------------------------------------------------------- entry points

function M.generate(request)
	S = request
	S.level = m_max(10, m_min(100, S.level or 90))
	S.budget = m_max(1, m_min(3, S.budget or 2))
	B = BUDGET[S.budget]
	S.focus = S.focus or "balanced"
	M.picks, M.order, M.alternatives, M.uniqueAlts = {}, {}, {}, {}
	supportList, modPoolCache = nil, {}
	math.randomseed(1)
	progress(1, "start", "")
	newBuild()
	spec = build.spec
	local asc = chooseClass()
	S.class, M.ascendancy = asc.class, asc.name
	build.characterLevel, build.characterLevelAutoMode = S.level, false
	spec:SelectClass(asc.classId)
	if S.level >= 25 then spec:SelectAscendClass(asc.id) end
	allocQuests()
	build.configTab.input.enemyIsBoss = "Boss"
	-- Elemental resistance penalty grows by 10% with every act
	local penalty = 0
	for _, l in ipairs { 16, 33, 46, 54, 61, 65 } do if S.level >= l then penalty = penalty - 10 end end
	build.configTab.input.resistancePenalty = penalty
	if S.theme == "poison" then build.configTab.input.conditionEnemyPoisoned = true end
	if S.theme == "bleed" then build.configTab.input.conditionEnemyBleeding = true end
	if S.theme == "lightning" then build.configTab.input.conditionEnemyShocked = true end
	if S.theme == "cold" then build.configTab.input.conditionEnemyChilled = true end
	if S.theme == "fire" or S.theme == "ignite" then build.configTab.input.conditionEnemyIgnited = true end
	build.configTab:BuildModList()
	refreshAll()

	local alts = chooseSkill()
	if #alts == 0 then error("NO_SKILL") end
	local main = alts[1]
	for i = 2, m_min(4, #alts) do t_insert(M.alternatives, { name = alts[i].gem.name, weapon = alts[i].weapon, ratio = alts[i].dps / m_max(1, main.dps), setup = alts[i].comfort < -0.2 or nil }) end
	local group = setMain(main.gem, main.weapon)
	S.weaponType = main.weapon
	progress(25, "supports", main.gem.name)
	socketSupports(group, m_min(3, supportSockets()))
	growAscendancy()
	gearPass(1, 28, 38)
	addBuffs()
	local max = maxPoints()
	growTree(m_floor(max * 0.55), 40, 58)
	socketSupports(group, supportSockets())
	gearPass(2, 58, 70)
	local nJewels = S.level >= 60 and m_min(B.jewels, m_floor((S.level - 50) / 7)) or 0
	placeJewels(nJewels, 70, 72)
	growTree(max, 72, 84)
	addBuffs()
	pruneTree(8, 84, 91)
	-- ascendancy again, now that the build has its real shape
	for id, n in pairs(spec.allocNodes) do
		if n.ascendancyName and n.type ~= "AscendClassStart" then n.alloc = false spec.allocNodes[id] = nil end
	end
	spec:BuildAllDependsAndPaths()
	refresh()
	growAscendancy()
	gearPass(0, 91, 96) -- same bases, mods chosen again for the finished tree
	addBuffs()
	if S.uniques then uniquePass(S.budget == 1 and 1 or 3) end
	anoint()
	flasks()
	progress(98, "finish", "")
	socketSupports(group, supportSockets())
	fillMinions(group)
	local r = result()
	progress(100, "done", "")
	return r
end

---------------------------------------------------------------- editing

-- Goes back to a finished build (the table M.generate returned) so it can be edited.
function M.open(saved)
	S = saved.request
	B = BUDGET[S.budget]
	supportList, modPoolCache = nil, {}
	loadBuildFromXML(saved.xml, saved.name)
	spec = build.spec
	M.ascendancy, M.alternatives, M.order = saved.ascendancy, saved.alternatives or {}, saved.tree.order or {}
	M.picks, M.uniqueAlts = {}, {}
	for slot, p in pairs(saved.session.picks) do
		p.base = p.base and data.itemBases[p.base]
		if p.base or p.unique then M.picks[slot] = p end
	end
	for _, g in ipairs(saved.gear) do M.uniqueAlts[g.slot] = g.uniqueAlternatives or {} end
	refreshAll()
	return result()
end

local function modSource(slot)
	if slot:find("^Jewel") then return "Jewel", 2 elseif slot:find("^Flask") then return "Flask", 1 elseif slot:find("^Charm") then return "Charm", 1 end
	return "Item", 3
end

local function mainGem() return build.skillsTab.socketGroupList[1].gemList[1].gemData end

-- Item types that can go in a slot; unlike the generator, off-hand weapons are allowed too.
local function editTypes(slot)
	if slot:find("^Jewel") then return { "Jewel" } elseif slot:find("^Flask") then return { "Flask" } elseif slot:find("^Charm") then return { "Charm" } end
	local out, seen = {}, {}
	local function add(t) if t and not seen[t] then seen[t] = true t_insert(out, t) end end
	if slot == "Weapon 1" then
		add(S.weaponType)
		local asked = S.weapon
		S.weapon = nil
		for _, t in ipairs(skillWeapons(mainGem())) do add(t) end
		S.weapon = asked
		if not mainGem().grantedEffect.skillTypes[SkillType.Attack] then add("Wand") add("Staff") add("Sceptre") end
	else
		for _, t in ipairs(slotTypes(slot)) do add(t) end
		if slot == "Weapon 2" and data.weaponTypeInfo[S.weaponType or ""] and data.weaponTypeInfo[S.weaponType].oneHand then
			for _, t in ipairs(MARTIAL) do if data.weaponTypeInfo[t] and data.weaponTypeInfo[t].oneHand then add(t) end end
			add("Sceptre")
		end
	end
	return out
end

local function editBases(slot)
	topBases(slot, 0) -- fills basesByType
	local out, seen = {}, {}
	for _, t in ipairs(editTypes(slot)) do
		for _, b in ipairs(basesByType[t] or {}) do
			-- some bases share their name and differ in their implicit
			local key = b.name .. "|" .. (b.implicit or "")
			if usableBase(b) and not seen[key] then
				local item = makeItem(b, {})
				if item and build.itemsTab:IsItemValidForSlot(item, slot) then
					seen[key] = true
					t_insert(out, b)
				end
			end
		end
	end
	return out
end

-- Every mod that can roll on a base, with all its tiers (best first).
local function editMods(base, source)
	local fam, out = {}, {}
	for id, mod in pairs(data.itemMods[source]) do
		if (mod.type == "Prefix" or mod.type == "Suffix") and modWeight(mod, base.tags) > 0 then
			local shape = ""
			for _, l in ipairs(mod) do shape = shape .. "|" .. l:gsub("%(?%-?[%d%.]+%-?[%d%.]*%)?", "#") end
			local key = mod.type .. mod.group .. shape
			if not fam[key] then
				fam[key] = { type = mod.type, group = mod.group, tiers = {} }
				t_insert(out, fam[key])
			end
			t_insert(fam[key].tiers, { id = id, level = mod.level, ranges = { unpack(mod) } })
		end
	end
	for _, f in ipairs(out) do table.sort(f.tiers, function(a, b) if a.level ~= b.level then return a.level > b.level end return a.id > b.id end) end
	table.sort(out, function(a, b) return a.tiers[1].id < b.tiers[1].id end)
	return out
end

local function slotUniques(slot)
	local types, out = {}, {}
	for _, t in ipairs(editTypes(slot)) do types[t] = true end
	for _, u in pairs(main.uniqueDB.list) do
		if u.base and types[u.base.type] and usableBase(u.base) and (u.requirements and u.requirements.level or 0) <= S.level and build.itemsTab:IsItemValidForSlot(u, slot) then t_insert(out, u) end
	end
	table.sort(out, function(a, b) return a.name < b.name end)
	return out
end

-- Everything the editor offers for a slot and a base (the equipped one by default).
function M.options(q)
	local slot, pick = q.slot, equipped(q.slot) and M.picks[q.slot]
	local source, limit = modSource(slot)
	local r = { slot = slot, limit = limit, roll = B.roll, bases = {}, uniques = {}, mods = {}, runes = {}, anoints = {} }
	for _, b in ipairs(editBases(slot)) do t_insert(r.bases, { id = b.id, name = b.name, type = b.type, level = b.req and b.req.level or 0, implicit = b.implicit }) end
	for _, u in ipairs(slotUniques(slot)) do
		local mods = {}
		for _, l in ipairs(u.explicitModLines) do if u:GetModLineVariantCount(l) > 0 then t_insert(mods, plain(itemLib.formatModLine(l))) end end
		t_insert(r.uniques, { id = u.name, name = plain(u.title or u.name), base = u.baseName, mods = mods })
	end
	r.pick = pick and session().picks[slot] or nil
	local base = q.base and data.itemBases[q.base] or not q.base and pick and pick.base
	if base then
		r.base = base.id
		r.mods = editMods(base, source)
		local item = makeItem(base, {})
		r.props = itemProps(item)
		local ok, valid = pcall(function() return build.itemsTab:GetValidRunesForItem(item) end)
		r.sockets = (base.weapon or base.armour) and base.socketLimit or 0
		if ok and r.sockets > 0 then
			for _, x in ipairs(valid) do
				if x.name ~= "None" and (x.levelReq or 0) <= S.level then
					local l = {}
					for _, t in ipairs(x.lines) do if not t:find("^Bonded:") then t_insert(l, t) end end
					t_insert(r.runes, { name = x.name, text = table.concat(l, " / ") })
				end
			end
		end
		if base.type == "Amulet" then
			for _, n in pairs(spec.nodes) do
				if n.type == "Notable" and not n.ascendancyName and n.recipe and #n.recipe > 0 then t_insert(r.anoints, { name = n.dn, stats = n.sd, recipe = n.recipe }) end
			end
			table.sort(r.anoints, function(a, b) return a.name < b.name end)
		end
	end
	return r
end

local function unequip(slot)
	local item = equipped(slot)
	M.picks[slot], M.uniqueAlts[slot] = nil, nil
	if not item then return end
	build.itemsTab.slots[slot]:SetSelItemId(0)
	build.itemsTab:DeleteItem(item, true)
	refresh()
end

local function putOn(slot, item, pick)
	if not item or not item.base then error("BAD_ITEM", 0) end
	M.picks[slot], M.uniqueAlts[slot] = pick, nil
	equip(slot, item)
	if slot == "Weapon 1" then
		S.weaponType = item.base.type
		local off = equipped("Weapon 2")
		if off and not build.itemsTab:IsItemValidForSlot(off, "Weapon 2") then unequip("Weapon 2") end
	end
end

-- Whatever is left has to be reachable in the order it is listed, so it can be followed while levelling.
local function sortOrder()
	local left, placed, out = {}, {}, {}
	for _, id in ipairs(M.order) do if spec.allocNodes[id] then t_insert(left, id) end end
	for id, n in pairs(spec.allocNodes) do if n.type == "ClassStart" then placed[id] = true end end
	while #left > 0 do
		local at
		for i, id in ipairs(left) do
			for _, l in ipairs(spec.nodes[id].linked) do if placed[l.id] then at = i break end end
			if at then break end
		end
		local id = table.remove(left, at or 1)
		placed[id] = true
		t_insert(out, id)
	end
	M.order = out
end

local EDIT = {}

function EDIT.take(op)
	local node = spec.nodes[op.id]
	if not node or node.alloc or not node.path or #node.path == 0 then error("NO_PATH", 0) end
	allocate(node)
	if not node.alloc then error("NO_PATH", 0) end
end

function EDIT.drop(op)
	local node = spec.allocNodes[op.id]
	if not node or node.isQuestReward or node.isFreeAllocate or node.type:find("ClassStart") then error("NO_DROP", 0) end
	spec:DeallocNode(node)
	for slot in pairs(M.picks) do
		local id = tonumber(slot:match("^Jewel (%d+)$"))
		if id and not spec.allocNodes[id] then unequip(slot) end
	end
	sortOrder()
end

-- Attribute of a node, or the option of a reward that lets you choose
function EDIT.choose(op)
	if op.attribute then spec:SwitchAttributeNode(op.id, op.attribute) else spec:SwitchVariantNode(op.id, op.option) end
	spec:BuildAllDependsAndPaths()
	-- the node may be a new object: the list of taken nodes has to hold the current one
	spec.allocNodes[op.id] = spec.nodes[op.id]
end

function EDIT.remove(op) unequip(op.slot) end

function EDIT.equip(op)
	if op.unique then
		for _, u in pairs(main.uniqueDB.list) do
			if u.name == op.unique then
				local copy = new("Item"):Item(u:BuildRaw())
				copy:BuildModList()
				return putOn(op.slot, copy, { unique = u.name, edited = true })
			end
		end
		error("BAD_ITEM", 0)
	end
	local base = data.itemBases[op.base]
	if not base then error("BAD_ITEM", 0) end
	local source = modSource(op.slot)
	local pick = { base = base, mods = {}, runes = {}, edited = true }
	for _, m in ipairs(op.mods or {}) do
		local mod = m.id and data.itemMods[source][m.id]
		if mod then
			local lines = {}
			for _, l in ipairs(mod) do t_insert(lines, rollLine(l, m.roll)) end
			t_insert(pick.mods, { id = m.id, roll = m.roll, type = mod.type, group = mod.group, level = mod.level, lines = lines, ranges = { unpack(mod) } })
		elseif m.text then
			t_insert(pick.mods, { type = "Custom", lines = { m.text } })
		end
	end
	local plainItem = makeItem(base, {})
	for _, name in ipairs(op.runes or {}) do
		for _, r in ipairs(build.itemsTab:GetValidRunesForItem(plainItem)) do if r.name == name then t_insert(pick.runes, r) break end end
	end
	for _, n in pairs(spec.nodes) do
		if op.anoint and n.dn == op.anoint and n.type == "Notable" and n.recipe and #n.recipe > 0 then pick.anoint = { name = n.dn, stats = n.sd, recipe = n.recipe } break end
	end
	local item = makeItem(base, pick.mods, { runes = pick.runes, anoint = pick.anoint and pick.anoint.name })
	putOn(op.slot, item, pick)
	-- Lines Path of Building does not understand stay on the item but change no number
	local unknown = {}
	for _, l in ipairs(item.explicitModLines) do
		if l.extra then for _, m in ipairs(op.mods) do if m.text and l.line == m.text then t_insert(unknown, m.text) end end end
	end
	return unknown
end

-- The generator's own choice of mods and runes for a base
function EDIT.craft(op)
	local base, old = data.itemBases[op.base], M.picks[op.slot]
	if not base then error("BAD_ITEM", 0) end
	local source, limit = modSource(op.slot)
	if MAGIC_MODS[base.type] then
		local chosen = magicMods(base)
		return putOn(op.slot, makeItem(base, chosen), { base = base, mods = chosen })
	end
	local item, _, mods = craft(op.slot, base, source, limit, limit)
	if not item then error("BAD_ITEM", 0) end
	local anointed = base.type == "Amulet" and old and old.anoint or nil
	if anointed then item = makeItem(base, mods, { anoint = anointed.name }) end
	local runes
	if source == "Item" then
		local best, _, r = pickRunes(op.slot, item, base, mods, anointed and anointed.name)
		item, runes = best, r
	end
	putOn(op.slot, item, { base = base, mods = mods, runes = runes, anoint = anointed })
end

function M.edit(op)
	local unknown = EDIT[op.op](op)
	refresh()
	local r = result()
	r.unknown = unknown
	return r
end

-- What taking or leaving a node would change, without doing it.
function M.peek(q)
	local node = spec.nodes[q.id]
	if not node then return {} end
	local r, set = { ids = {}, drop = node.alloc or nil }, {}
	for _, n in ipairs(node.alloc and node.depends or not node.alloc and node.path and spec:GetEffectiveAllocationPath(node) or {}) do
		if not n.isFreeAllocate and (n.alloc or false) == (node.alloc or false) then set[n] = true t_insert(r.ids, n.id) end
	end
	if #r.ids == 0 then return r end
	local function sum(o) return (o.CombinedDPS or 0) + (o.Minion and o.Minion.CombinedDPS or 0) end
	local now = calc({}, false)
	local dps, ehp = sum(now), now.TotalEHP or 0
	local ok, o = pcall(calc, node.alloc and { removeNodes = set } or { addNodes = set }, false)
	if ok and dps > 0 and ehp > 0 then r.dps, r.ehp = sum(o) / dps - 1, (o.TotalEHP or 0) / ehp - 1 end
	return r
end

-- Static data for the interface: classes, skills and the passive tree geometry.
function M.catalog()
	local out = { ascendancies = {}, skills = {}, weapons = MARTIAL }
	for _, a in ipairs(ascendancies()) do t_insert(out.ascendancies, { class = a.class, name = a.name }) end
	local seen = {}
	for _, g in pairs(data.gems) do
		if not g.grantedEffect.support and (g.Tier or 0) > 0 and not seen[g.name] then
			seen[g.name] = true
			t_insert(out.skills, { name = g.name, tags = g.tagString, persistent = hasTag(g, "Persistent") or nil })
		end
	end
	table.sort(out.skills, function(a, b) return a.name < b.name end)
	return out
end

function M.treeGeometry()
	local t = build.spec.tree
	local nodes, edges = {}, {}
	for id, n in pairs(build.spec.nodes) do
		if n.x and n.y and n.type ~= "OnlyImage" then
			nodes[#nodes + 1] = { id, m_floor(n.x), m_floor(n.y), n.type, n.dn or "", n.sd or {}, n.ascendancyName or "", n.isQuestReward and 1 or 0, n.icon or "", n.o or 0, n.group and { m_floor(n.group.x), m_floor(n.group.y) } or nil }
			local bend = {}
			for _, c in ipairs(n.connections or {}) do bend[c.id] = c.orbit end
			for _, l in ipairs(n.linked or {}) do
				if l.id > id and l.x and l.type ~= "OnlyImage" and (l.ascendancyName or "") == (n.ascendancyName or "") and l.type ~= "ClassStart" and n.type ~= "ClassStart" then
					local orbit = bend[l.id]
					-- the curve is stored by the node that owns the connection, and turns the other way seen from its neighbour
					if not orbit then for _, c in ipairs(l.connections or {}) do if c.id == id then orbit = -c.orbit end end end
					edges[#edges + 1] = { id, l.id, orbit or 0 }
				end
			end
		end
	end
	local discs = {}
	for _, c in pairs(t.classes) do
		for _, a in pairs(c.classes) do
			if a.background then discs[a.name] = { m_floor(a.background.x), m_floor(a.background.y), a.background.width } end
		end
	end
	return { version = build.spec.treeVersion, nodes = nodes, edges = edges, discs = discs, orbits = t.orbitRadii }
end

return M
