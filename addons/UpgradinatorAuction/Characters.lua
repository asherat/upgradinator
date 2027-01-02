local _, addon = ...

local LINKED_ITEM = "|Hitem:(%d+)"
local HOLDING_FIELDS = { "bags", "bank", "mail" }

local characters = {}

addon.characters = characters

local function isShown()
  return true
end

local function addWorn(wanted, saved)
  for _, link in pairs(saved.record.equipment or {}) do
    local itemId = tonumber(string.match(link, LINKED_ITEM))
    if itemId then
      wanted[itemId] = true
    end
  end
end

local function addHeld(wanted, holder)
  for _, field in ipairs(HOLDING_FIELDS) do
    for itemId in pairs(holder[field] or {}) do
      wanted[tonumber(itemId)] = true
    end
  end
end

function characters.saved()
  local saved = addon.rules:savedCharacters(UpgradinatorDB, UpgradinatorDB.addonVersion or "")
  return saved, addon.rules:inventoryOf(saved, isShown)
end

function characters.itemIds(saved, inventory)
  local wanted = {}
  for _, character in ipairs(saved) do
    addWorn(wanted, character)
  end
  for _, holder in pairs(inventory and inventory.characters or {}) do
    addHeld(wanted, holder)
  end
  return wanted
end

local function playerOf(saved)
  return {
    character = { slug = saved.slug, displayName = saved.displayName, hiddenItemIds = {} },
    snapshot = addon.rules:addonSnapshot(saved),
    isCurrent = type(saved.record.character) == "table" and saved.record.character.guid == UnitGUID("player")
  }
end

local function currentOf(players)
  for _, player in ipairs(players) do
    if player.isCurrent then
      return player
    end
  end
  return nil
end

local function comesFirst(first, second)
  if first.isCurrent ~= second.isCurrent then
    return first.isCurrent
  end
  if first.snapshot.level ~= second.snapshot.level then
    return first.snapshot.level > second.snapshot.level
  end
  return first.character.displayName < second.character.displayName
end

local function besideCurrent(players)
  local current = currentOf(players)
  local beside = {}
  for _, player in ipairs(players) do
    if current and player.snapshot.ruleset == current.snapshot.ruleset and player.snapshot.factionType == current.snapshot.factionType then
      beside[#beside + 1] = player
    end
  end
  table.sort(beside, comesFirst)
  return beside
end

function characters.players(saved)
  local players = {}
  for index, character in ipairs(saved) do
    players[index] = playerOf(character)
  end
  return besideCurrent(players)
end
