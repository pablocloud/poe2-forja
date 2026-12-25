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

local function answer(f)
	return function(json)
		local ok, r = xpcall(f, function(e)
			-- short codes are for the interface; anything else is a real failure
			local code = type(e) == "string" and (e:find("NO_SKILL") and "NO_SKILL" or e:match("^%u+_%u+$"))
			return code or debug.traceback(tostring(e))
		end, dkjson.decode(json))
		return dkjson.encode(ok and r or { error = r })
	end
end

forja_generate = answer(gen.generate)
forja_open = answer(gen.open) -- a finished build, to go on editing it
forja_edit = answer(gen.edit) -- one change to the open build
forja_options = answer(gen.options) -- what can go in a gear slot
forja_peek = answer(gen.peek) -- effect of taking or leaving a passive
