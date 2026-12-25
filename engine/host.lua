-- Boots the Path of Building engine headless. The working directory must be engine/pob/src.
-- The host (Rust) may define: host_progress(pct, key, detail), host_deflate(bytes), host_inflate(bytes)
arg = arg or {}
package.path = "../../lib/?.lua;../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path

local realPrint, realRead = print, io.read
print = function() end
io.read = function() return "" end -- the wrapper waits for a key when something fails
dofile("HeadlessWrapper.lua")
print, io.read = realPrint, realRead
ConPrintf = function() end
if __mainObject__.promptMsg then error("ENGINE: " .. tostring(__mainObject__.promptMsg)) end
if host_deflate then Deflate, Inflate = host_deflate, host_inflate end
newBuild()

local dkjson = require "dkjson"
local gen = dofile("../../gen.lua")

function forja_catalog() return dkjson.encode(gen.catalog()) end
function forja_tree() return dkjson.encode(gen.treeGeometry()) end
function forja_generate(json)
	local ok, r = xpcall(gen.generate, function(e)
		if type(e) == "string" and e:find("NO_SKILL") then return "NO_SKILL" end
		return debug.traceback(tostring(e))
	end, dkjson.decode(json))
	if not ok then return dkjson.encode({ error = r }) end
	return dkjson.encode(r)
end
