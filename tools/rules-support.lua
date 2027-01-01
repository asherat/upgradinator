local window = {}
local Nothing = {}

local function isNothing(value)
  return value == nil or value == false or value == 0 or value == "" or value ~= value
end

local function given(value)
  if isNothing(value) then
    return nil
  end
  return value
end

local function truth(value)
  return not isNothing(value)
end

local function plainText(value)
  if type(value) == "number" then
    return string.format("%.14g", value)
  end
  return tostring(value)
end

local function keyOf(key)
  if type(key) == "string" then
    local first = string.byte(key)
    if first and first >= 48 and first <= 57 then
      local number = tonumber(key)
      if number and plainText(number) == key then
        return number
      end
    end
  end
  return key
end

local function comesBefore(first, second)
  if type(first) ~= type(second) then
    return type(first) == "number"
  end
  return first < second
end

local function sortedKeys(source)
  local keys = {}
  for key in pairs(source) do
    keys[#keys + 1] = key
  end
  table.sort(keys, comesBefore)
  return keys
end

local function keysOf(source)
  local keys = sortedKeys(source)
  for index, key in ipairs(keys) do
    keys[index] = plainText(key)
  end
  return keys
end

local function valuesOf(source)
  local values = sortedKeys(source)
  for index, key in ipairs(values) do
    values[index] = source[key]
  end
  return values
end

local function entriesOf(source)
  local entries = sortedKeys(source)
  for index, key in ipairs(entries) do
    entries[index] = { plainText(key), source[key] }
  end
  return entries
end

local function numberOf(value)
  if value == true then
    return 1
  end
  if value == false then
    return 0
  end
  return tonumber(value)
end

local function textOf(value)
  if value == nil then
    return "undefined"
  end
  return plainText(value)
end

local function numberOfEach(_, value)
  return numberOf(value)
end

local function textOfEach(_, value)
  return textOf(value)
end

local function truthOfEach(_, value)
  return truth(value)
end

local function identityText(value)
  if type(value) ~= "table" then
    return plainText(value)
  end
  local parts = {}
  for _, key in ipairs(sortedKeys(value)) do
    parts[#parts + 1] = plainText(key) .. "=" .. identityText(value[key])
  end
  return "{" .. table.concat(parts, ",") .. "}"
end

local function bitAnd(first, second)
  local result = 0
  local bit = 1
  while first > 0 and second > 0 do
    if first % 2 == 1 and second % 2 == 1 then
      result = result + bit
    end
    first = math.floor(first / 2)
    second = math.floor(second / 2)
    bit = bit * 2
  end
  return result
end

local function assignOver(target, source, cleared)
  for _, key in ipairs(cleared) do
    target[key] = nil
  end
  for key, value in pairs(source or {}) do
    target[key] = value
  end
  return target
end

local function pushAll(list, added)
  local count = #list
  for index = 1, #added do
    list[count + index] = added[index]
  end
end

local function withoutGaps(...)
  local kept = {}
  for index = 1, select("#", ...) do
    local value = select(index, ...)
    if value ~= nil then
      kept[#kept + 1] = value
    end
  end
  return kept
end

local function cacheKeys(...)
  local keys = {}
  for index = 1, select("#", ...) do
    local key = select(index, ...)
    if key == nil then
      key = Nothing
    end
    keys[index] = key
  end
  return keys
end

local function neededProfession(text)
  local profession, level = string.match(text, "^Requires (.+) %((%d+)%)$")
  if profession == nil then
    return nil
  end
  return { text, profession, level }
end

local function needsQuestie(name)
  error("The rules asked for Questie's " .. name .. ", which the addon doesn't read")
end

local function mergeRuns(compare, from, to, start, middle, stop)
  local left = start
  local right = middle
  for position = start, stop - 1 do
    if left < middle and (right >= stop or compare(nil, from[left], from[right]) <= 0) then
      to[position] = from[left]
      left = left + 1
    else
      to[position] = from[right]
      right = right + 1
    end
  end
end

local function stableSort(list, compare)
  local count = #list
  local width = 1
  local from = list
  local to = {}
  while width < count do
    for start = 1, count, 2 * width do
      mergeRuns(compare, from, to, start, math.min(start + width, count + 1), math.min(start + 2 * width, count + 1))
    end
    from, to = to, from
    width = width * 2
  end
  if from ~= list then
    for index = 1, count do
      list[index] = from[index]
    end
  end
  return list
end
