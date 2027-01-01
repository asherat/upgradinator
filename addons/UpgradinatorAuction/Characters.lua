local _, addon = ...

local LINKED_ITEM = "|Hitem:(%d+)"
local HOLDING_FIELDS = { "bags", "bank", "mail" }

local characters = {}

addon.characters = characters

local function addKeys(wanted, held)
  for itemId in pairs(held or {}) do
    wanted[itemId] = true
  end
end

local function addRecord(wanted, record)
  for _, link in pairs(record.equipment or {}) do
    local itemId = tonumber(string.match(link, LINKED_ITEM))
    if itemId then
      wanted[itemId] = true
    end
  end
  for _, field in ipairs(HOLDING_FIELDS) do
    addKeys(wanted, record[field])
  end
  for _, letter in ipairs(record.sentMail or {}) do
    addKeys(wanted, letter.items)
  end
end

function characters.itemIds()
  local wanted = {}
  for _, record in pairs(UpgradinatorDB.characters) do
    addRecord(wanted, record)
  end
  return wanted
end

local function isShown()
  return true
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

function characters.read()
  local saved = addon.rules:savedCharacters(UpgradinatorDB, UpgradinatorDB.addonVersion or "")
  local players = {}
  for index, character in ipairs(saved) do
    players[index] = playerOf(character)
  end
  return besideCurrent(players), addon.rules:inventoryOf(saved, isShown)
end
