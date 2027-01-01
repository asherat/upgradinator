local _, addon = ...

local CELL = "([^|]*)|"
local ROW_ID = "^(%d+)|"

local catalog = {}
local rowsById = nil

addon.catalog = catalog

local function cellValue(packed, field, text)
  if text == "" then
    return nil
  end
  if packed.shared[field] then
    return packed.shared[field][tonumber(text)]
  end
  if field == "name" then
    return text
  end
  return tonumber(text)
end

local function unpackedRow(packed, row)
  local entry = {}
  local position = 0
  for text in string.gmatch(row, CELL) do
    position = position + 1
    local field = packed.fields[position]
    entry[field] = cellValue(packed, field, text)
  end
  return entry
end

local function unpacked(packed)
  local entries = {}
  for index, row in ipairs(packed.rows) do
    local entry = unpackedRow(packed, row)
    if packed.isList then
      entries[index] = entry
    else
      entries[entry.id] = entry
    end
    addon.breathe()
  end
  return entries
end

local function itemRows()
  if rowsById == nil then
    rowsById = {}
    for _, row in ipairs(addon.packed.FOREVER_ITEMS.rows) do
      rowsById[tonumber(string.match(row, ROW_ID))] = row
    end
  end
  return rowsById
end

function catalog.load()
  for name, packed in pairs(addon.packed) do
    if name ~= "FOREVER_ITEMS" and addon.ruleData[name] == nil then
      addon.ruleData[name] = unpacked(packed)
    end
  end
end

function catalog.itemIds()
  local itemIds = {}
  local added = {}
  local function add(itemId)
    if itemId and not added[itemId] then
      added[itemId] = true
      itemIds[#itemIds + 1] = itemId
    end
  end
  for itemId in pairs(itemRows()) do
    add(itemId)
  end
  for itemId in pairs(addon.ruleData.FOREVER_CRAFTING_ITEMS) do
    add(itemId)
  end
  for _, recipe in ipairs(addon.ruleData.FOREVER_RECIPES) do
    add(recipe.teachingItemId)
  end
  return itemIds
end

function catalog.useItems(isWanted)
  local packed = addon.packed.FOREVER_ITEMS
  local items = {}
  for _, row in ipairs(packed.rows) do
    if isWanted(tonumber(string.match(row, ROW_ID))) then
      items[#items + 1] = unpackedRow(packed, row)
    end
    addon.breathe()
  end
  addon.ruleData.FOREVER_ITEMS = items
end
