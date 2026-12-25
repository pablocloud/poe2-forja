-- Minimal replacement for the native lua-utf8 module (only what the engine uses headless).
local M = {}
for k, v in pairs(string) do M[k] = v end
function M.next(s, i, n)
	i = i or 1; n = n or 1
	local len = #s
	if n >= 0 then
		for _ = 1, n do
			if i > len then return nil end
			i = i + 1
			while i <= len do local b = s:byte(i); if b < 128 or b >= 192 then break end; i = i + 1 end
		end
	else
		for _ = 1, -n do
			if i <= 1 then return nil end
			i = i - 1
			while i > 1 do local b = s:byte(i); if b < 128 or b >= 192 then break end; i = i - 1 end
		end
	end
	return i
end
return M
