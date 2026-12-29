import { readFileSync } from "node:fs";
import { LuaFactory } from "wasmoon";

const FAKE_WOW_CLIENT = `
printed = {}

function print(...)
  local parts = {}
  for index = 1, select("#", ...) do
    parts[#parts + 1] = tostring((select(index, ...)))
  end
  printed[#printed + 1] = table.concat(parts, " ")
end

SlashCmdList = {}

local frames = {}
local Frame = {}
Frame.__index = Frame

unknownEvents = {}

function Frame:RegisterEvent(event)
  if unknownEvents[event] then
    error('Attempt to register unknown event ' .. event)
  end
  self.events[event] = true
end

function Frame:SetScript(kind, handler)
  self.scripts[kind] = handler
end

function CreateFrame()
  local made = setmetatable({ events = {}, scripts = {} }, Frame)
  frames[#frames + 1] = made
  return made
end

function fireEvent(event, ...)
  for _, made in ipairs(frames) do
    if made.events[event] and made.scripts.OnEvent then
      made.scripts.OnEvent(made, event, ...)
    end
  end
end

function isListening(event)
  for _, made in ipairs(frames) do
    if made.events[event] then
      return true
    end
  end
  return false
end

local clock = 0
local pending = {}

function GetTime()
  return clock
end

function time()
  return 1796000000 + math.floor(clock)
end

C_Timer = {}

function C_Timer.After(seconds, callback)
  pending[#pending + 1] = { at = clock + seconds, callback = callback }
end

function C_Timer.NewTicker(seconds, callback)
  local ticker = { cancelled = false }
  function ticker:Cancel()
    self.cancelled = true
  end
  local function tick()
    if not ticker.cancelled then
      callback(ticker)
      C_Timer.After(seconds, tick)
    end
  end
  C_Timer.After(seconds, tick)
  return ticker
end

function advanceTime(seconds)
  local target = clock + seconds
  while true do
    local nextIndex = nil
    for index, timer in ipairs(pending) do
      if timer.at <= target and (nextIndex == nil or timer.at < pending[nextIndex].at) then
        nextIndex = index
      end
    end
    if nextIndex == nil then
      break
    end
    local timer = table.remove(pending, nextIndex)
    clock = timer.at
    timer.callback()
  end
  clock = target
end

function GetBuildInfo()
  return "1.60.1", "71139", "Dec 1 2026", 16001
end

ITEM_REQ_REPUTATION = "Requires %s - %s"
FACTION_STANDING_LABEL1 = "Hated"
FACTION_STANDING_LABEL2 = "Hostile"
FACTION_STANDING_LABEL3 = "Unfriendly"
FACTION_STANDING_LABEL4 = "Neutral"
FACTION_STANDING_LABEL5 = "Friendly"
FACTION_STANDING_LABEL6 = "Honored"
FACTION_STANDING_LABEL7 = "Revered"
FACTION_STANDING_LABEL8 = "Exalted"

itemTooltips = {}
local cachedItems = {}

C_Item = {}

function C_Item.IsItemDataCachedByID(itemId)
  return cachedItems[itemId] == true
end

function C_Item.GetItemInfoInstant(itemId)
  return itemId, "", "", player.equipLocations[itemId] or ""
end

function C_Item.RequestLoadItemDataByID(itemId)
  local answer = itemTooltips[itemId]
  if answer == nil then
    return
  end
  local function answerRequest()
    if answer then
      cachedItems[itemId] = true
    end
    fireEvent("ITEM_DATA_LOAD_RESULT", itemId, answer ~= false)
  end
  C_Timer.After(0.05, answerRequest)
end

C_TooltipInfo = {}

function C_TooltipInfo.GetItemByID(itemId)
  local answer = itemTooltips[itemId]
  if not answer then
    return nil
  end
  local lines = {}
  for index, text in ipairs(answer) do
    lines[index] = { leftText = text }
  end
  return { lines = lines }
end

player = {
  name = "Testa", surname = "Hero", guid = "Player-1234-0012D687", className = "Druid", classFile = "DRUID",
  race = "Tauren", raceFile = "Tauren", raceId = 6, faction = "Horde", level = 44, money = 123456, pvp = true,
  links = {}, icons = {}, completedQuests = {}, questLog = {}, completeQuests = {}, factions = {},
  containerSlots = {}, containers = {}, inbox = {}, sendSlots = {}, openProfession = nil, recipes = {}, equipLocations = {}, knownSpells = {}
}

function hooksecurefunc(owner, name, hook)
  if type(owner) == "string" then
    owner, name, hook = _G, owner, name
  end
  local original = owner[name]
  owner[name] = function(...)
    local answer = original(...)
    hook(...)
    return answer
  end
end

ATTACHMENTS_MAX_SEND = 12

function SendMail(recipient, subject, body)
end

function GetSendMailItem(index)
  local item = player.sendSlots[index]
  if item then
    return "Item " .. item.itemID, item.itemID, 0, item.count, 1
  end
  return nil
end

function GetSendMailItemLink(index)
  local item = player.sendSlots[index]
  if item then
    return item.link
  end
  return nil
end

recipeScans = 0
NUM_BAG_SLOTS = 4
NUM_BANKBAGSLOTS = 6
BANK_CONTAINER = -1
ATTACHMENTS_MAX_RECEIVE = 12
C_Container = {}

function C_Container.GetContainerNumSlots(bag)
  return player.containerSlots[bag] or 0
end

function C_Container.GetContainerItemInfo(bag, slot)
  local container = player.containers[bag]
  if container then
    return container[slot]
  end
  return nil
end

function GetInboxNumItems()
  return #player.inbox
end

function GetInboxHeaderInfo(index)
  local letter = player.inbox[index]
  if letter then
    return nil, nil, "Sender", "Subject", 0, letter.codAmount or 0, 29.9, #letter
  end
  return nil
end

function GetInboxItem(index, attachment)
  local letter = player.inbox[index]
  local item = letter and letter[attachment]
  if item then
    return "Item " .. item.itemID, item.itemID, 0, item.count
  end
  return nil
end

function GetInboxItemLink(index, attachment)
  local letter = player.inbox[index]
  local item = letter and letter[attachment]
  if item then
    return item.link
  end
  return nil
end

C_TradeSkillUI = {}

function C_TradeSkillUI.GetBaseProfessionInfo()
  return player.openProfession
end

function C_TradeSkillUI.GetAllRecipeIDs()
  recipeScans = recipeScans + 1
  local recipeIds = {}
  for index, recipe in ipairs(player.recipes) do
    recipeIds[index] = recipe.recipeID
  end
  return recipeIds
end

function C_TradeSkillUI.GetRecipeInfo(recipeId)
  for _, recipe in ipairs(player.recipes) do
    if recipe.recipeID == recipeId then
      return recipe
    end
  end
  return nil
end

function UnitName()
  return player.name, player.surname
end

function UnitClass()
  return player.className, player.classFile
end

function UnitFactionGroup()
  return player.faction, player.faction
end

function UnitGUID()
  return player.guid
end

function UnitRace()
  return player.race, player.raceFile, player.raceId
end

function UnitLevel()
  return player.level
end

function GetMoney()
  return player.money
end

function GetInventoryItemLink(_, slot)
  return player.links[slot]
end

function GetInventoryItemTexture(_, slot)
  return player.icons[slot]
end

Enum = { GameRule = { PvPRuleset = 1, HardcoreRuleset = 2, RPRuleset = 3, SelfFoundAllowed = 4 } }
C_GameRules = {}

function C_GameRules.IsGameRuleActive(rule)
  return rule == Enum.GameRule.PvPRuleset and player.pvp
end

C_QuestLog = {}

function C_QuestLog.GetAllCompletedQuestIDs()
  return player.completedQuests
end

function C_QuestLog.GetNumQuestLogEntries()
  return #player.questLog
end

function C_QuestLog.GetInfo(index)
  return player.questLog[index]
end

function C_QuestLog.IsComplete(questId)
  return player.completeQuests[questId] == true
end

C_SpellBook = {}

function C_SpellBook.IsSpellKnown(spellId)
  return player.knownSpells[spellId] == true
end

C_Reputation = {}

local function listedFactions()
  local listed = {}
  for _, faction in ipairs(player.factions) do
    if not faction.underFoldedHeader then
      listed[#listed + 1] = faction
    end
  end
  return listed
end

function C_Reputation.GetNumFactions()
  return #listedFactions()
end

function C_Reputation.GetFactionDataByIndex(index)
  return listedFactions()[index]
end

function C_Reputation.GetFactionDataByID(factionId)
  for _, faction in ipairs(player.factions) do
    if faction.factionID == factionId then
      return faction
    end
  end
  return nil
end

local function sortedKeys(source)
  local keys = {}
  for key in pairs(source) do
    keys[#keys + 1] = key
  end
  local function byKey(first, second)
    if type(first) == type(second) then
      return first < second
    end
    return type(first) == "number"
  end
  table.sort(keys, byKey)
  return keys
end

local function isList(source)
  local count = 0
  for _ in pairs(source) do
    count = count + 1
  end
  return count > 0 and count == #source
end

local function scalarText(value)
  if type(value) == "string" then
    return string.format("%q", value)
  end
  return tostring(value)
end

local function keyText(key)
  if type(key) == "number" then
    return "[" .. key .. "] = "
  end
  return "[" .. string.format("%q", key) .. "] = "
end

local function writeValue(value, lines, prefix, suffix)
  if type(value) ~= "table" then
    lines[#lines + 1] = prefix .. scalarText(value) .. suffix
    return
  end
  lines[#lines + 1] = prefix .. "{"
  if isList(value) then
    for index, entry in ipairs(value) do
      writeValue(entry, lines, "", ", -- [" .. index .. "]")
    end
  else
    for _, key in ipairs(sortedKeys(value)) do
      writeValue(value[key], lines, keyText(key), ",")
    end
  end
  lines[#lines + 1] = "}" .. suffix
end

function savedVariablesText(name)
  local lines = {}
  writeValue(_G[name], lines, name .. " = ", "")
  return "\\r\\n" .. table.concat(lines, "\\r\\n") .. "\\r\\n"
end
`;

export interface WowClient {
  run(code: string): Promise<unknown>;
  load(path: string | URL): Promise<unknown>;
  get<Value>(name: string): Value;
  printed(): string[];
  close(): void;
}

export async function wowClient(): Promise<WowClient> {
  const lua = await new LuaFactory().createEngine();
  await lua.doString(FAKE_WOW_CLIENT);
  return {
    run: function run(code: string): Promise<unknown> {
      return lua.doString(code);
    },
    load: function load(path: string | URL): Promise<unknown> {
      return lua.doString(readFileSync(path, "utf8"));
    },
    get: function get<Value>(name: string): Value {
      return lua.global.get(name);
    },
    printed: function printed(): string[] {
      return Object.values(lua.global.get("printed") || {});
    },
    close: function close(): void {
      lua.global.close();
    }
  };
}
