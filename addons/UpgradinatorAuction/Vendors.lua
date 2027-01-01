local addonName, addon = ...

local QUESTIE_CONTRACT = 8
local OTHER_SOURCES = { "npcDrops", "objectDrops", "questRewards" }

local vendors = {}

addon.vendors = vendors

local function database()
  if type(GetLibQuestieDB) ~= "function" then
    return nil
  end
  return (GetLibQuestieDB(QUESTIE_CONTRACT, addonName))
end

local function zoneName(zoneId)
  return zoneId and addon.ruleData.FOREVER_ZONES[zoneId]
end

local function spawnZone(spawns, mostCommonZone)
  if mostCommonZone and spawns[mostCommonZone] then
    return mostCommonZone
  end
  local lowest = nil
  for zoneId in pairs(spawns) do
    if lowest == nil or zoneId < lowest then
      lowest = zoneId
    end
  end
  return lowest
end

local function vendorZone(questie, npcId)
  local mostCommonZone = questie.Npc.zoneID(npcId)
  local found = spawnZone(questie.Npc.spawns(npcId) or {}, mostCommonZone)
  return zoneName(found) or zoneName(mostCommonZone) or zoneName(addon.ruleData.FOREVER_NPC_ZONES[npcId]) or ""
end

local function vendorSources(questie, itemId)
  local sources = {}
  for index, npcId in ipairs(questie.Item.vendors(itemId) or {}) do
    sources[index] = {
      type = "vendor",
      npcId = npcId,
      npc = questie.Npc.name(npcId) or "",
      title = questie.Npc.subName(npcId) or "",
      zone = vendorZone(questie, npcId),
      friendlyTo = questie.Npc.friendlyToFaction(npcId) or ""
    }
  end
  return sources
end

local function hasOtherSource(questie, itemId)
  for _, field in ipairs(OTHER_SOURCES) do
    local found = questie.Item[field](itemId)
    if found ~= nil and next(found) ~= nil then
      return true
    end
  end
  return false
end

local function itemDetail(questie, itemId)
  local sources = vendorSources(questie, itemId)
  if #sources == 0 and hasOtherSource(questie, itemId) then
    sources[1] = { type = "drop" }
  end
  if #sources == 0 then
    return nil
  end
  return { sources = sources, quests = {} }
end

function vendors.read()
  local questie = database()
  if questie == nil then
    return nil
  end
  local unknown = {}
  local function lookUp(items, itemId)
    if unknown[itemId] then
      return nil
    end
    local detail = itemDetail(questie, itemId)
    if detail == nil then
      unknown[itemId] = true
    else
      rawset(items, itemId, detail)
    end
    return detail
  end
  return { items = setmetatable({}, { __index = lookUp }), quests = {} }
end
