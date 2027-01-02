local PROBE_VERSION = "0.11.0"
local WORN_SLOT_FIRST = 1
local WORN_SLOT_LAST = 19
local TOOLTIP_LINES_LIMIT = 30
local SECOND_READ_SECONDS = 12
local SAMPLE_SIZE = 25
local EVENTS_LIMIT = 40
local AURAS_LIMIT = 40
local CHAT_PREFIX = "|cff33ff99Upgradinator probe:|r "
local DELAY_SECONDS = 5
local LEGACY_TREE_ID = 1188
local TREE_SCAN_FIRST = 1000
local TREE_SCAN_LAST = 1400
local SPEC_GROUPS = 2
local SECOND_COLUMN_FROM_X = 4000
local THIRD_COLUMN_FROM_X = 8000
local GEAR_LIMIT = 40
local MERCHANT_ITEMS_LIMIT = 250
local MERCHANTS_LIMIT = 30
local RECIPE_SAMPLE = 10
local RECIPE_READS_LIMIT = 20
local TRAINER_READS_PER_WINDOW = 2
local TRAINER_WINDOWS_LIMIT = 8
local TRAINER_SERVICES_LIMIT = 200
local CRAFT_LOG_LIMIT = 60
local BAG_READ_SECONDS = 2
local LIST_READ_SECONDS = 2
local LIST_READS_LIMIT = 30
local GEAR_EVENTS_LIMIT = 30
local LAST_BAG = 5
local BANK_BAGS = 7
local FALLBACK_BANK_FIRST = 5
local FALLBACK_BANK_LAST = 11
local MERCHANTS_FAVOR = 3402
local WEAPON_SPELLS = {
  [196] = "One-Handed Axes",
  [197] = "Two-Handed Axes",
  [198] = "One-Handed Maces",
  [199] = "Two-Handed Maces",
  [200] = "Polearms",
  [201] = "One-Handed Swords",
  [202] = "Two-Handed Swords",
  [203] = "Unarmed",
  [227] = "Staves",
  [264] = "Bows",
  [266] = "Guns",
  [1180] = "Daggers",
  [2567] = "Thrown",
  [5009] = "Wands",
  [5011] = "Crossbows",
  [15590] = "Fist Weapons"
}
local APPRENTICE_RECIPE_SPELLS = { 3275, 2963, 2152, 2660, 2330, 7421, 3923 }
local TRAINER_FILTERS = { "available", "unavailable", "used" }
local TALENT_EVENTS = {
  ACTIVE_TALENT_GROUP_CHANGED = true,
  PLAYER_TALENT_UPDATE = true,
  TRAIT_CONFIG_UPDATED = true,
  ACTIVE_COMBAT_CONFIG_CHANGED = true
}
local RULE_QUESTION_PREFIXES = { "Is", "Get", "Has", "Can" }
local KEPT_READINGS = { "bankGear", "inbox", "inboxGear", "merchants", "merchantsAfterUpdate", "trainers", "craftLog", "talentEvents", "talentEventsLater", "gearEvents", "listReads" }
local LISTENED_EVENTS = {
  "PLAYER_LOGIN",
  "PLAYER_ENTERING_WORLD",
  "PLAYER_EQUIPMENT_CHANGED",
  "UNIT_INVENTORY_CHANGED",
  "QUEST_DETAIL",
  "QUEST_COMPLETE",
  "QUEST_ACCEPTED",
  "QUEST_TURNED_IN",
  "MAIL_SHOW",
  "MAIL_INBOX_UPDATE",
  "MAIL_CLOSED",
  "MAIL_SEND_INFO_UPDATE",
  "MAIL_SEND_SUCCESS",
  "MAIL_FAILED",
  "BAG_UPDATE_DELAYED",
  "BANKFRAME_OPENED",
  "MERCHANT_SHOW",
  "MERCHANT_UPDATE",
  "TRADE_SKILL_LIST_UPDATE",
  "TRAINER_SHOW",
  "TRAINER_UPDATE",
  "ACTIVE_TALENT_GROUP_CHANGED",
  "PLAYER_TALENT_UPDATE",
  "TRAIT_CONFIG_UPDATED",
  "ACTIVE_COMBAT_CONFIG_CHANGED",
  "UNIT_SPELLCAST_SUCCEEDED",
  "CHAT_MSG_SKILL"
}
local MAIL_EVENTS = {
  MAIL_SHOW = true,
  MAIL_INBOX_UPDATE = true,
  MAIL_CLOSED = true,
  MAIL_SEND_INFO_UPDATE = true,
  MAIL_SEND_SUCCESS = true,
  MAIL_FAILED = true
}
local GEAR_EVENTS = {
  PLAYER_EQUIPMENT_CHANGED = true,
  UNIT_INVENTORY_CHANGED = true
}
local INBOX_SAMPLE = 10

local results = { probeVersion = PROBE_VERSION, rejectedEvents = {}, loadedAt = time() }
local frame = CreateFrame("Frame")
local delayedSnapshotScheduled = false
local bagReadScheduled = false
local merchantUpdatePending = false
local recipeReads = 0
local trainerReads = 0
local readingTrainer = false
local lastProfessionSkills = false
local lastListRead = nil

local function isSecret(value)
  return type(issecretvalue) == "function" and issecretvalue(value) == true
end

local function plain(value)
  if isSecret(value) then
    return "secret"
  end
  if type(value) == "function" or type(value) == "userdata" then
    return type(value)
  end
  return value
end

local function flat(source)
  if isSecret(source) or type(source) ~= "table" then
    return plain(source)
  end
  local copy = {}
  for name, value in pairs(source) do
    if not isSecret(value) and type(value) == "table" then
      copy[name] = "table"
    else
      copy[name] = plain(value)
    end
  end
  return copy
end

local function packed(...)
  local values = { n = select("#", ...) }
  for index = 1, values.n do
    values[index] = flat((select(index, ...)))
  end
  return values
end

local function record(name, check)
  local succeeded, outcome = pcall(check)
  if succeeded then
    results[name] = outcome
  else
    results[name] = { error = tostring(outcome) }
  end
end

local function firstOf(list, size)
  local sample = {}
  for index = 1, math.min(#list, size) do
    sample[index] = list[index]
  end
  return sample
end

local function resolved(path)
  local current = _G
  for part in string.gmatch(path, "[^%.]+") do
    if type(current) ~= "table" then
      return nil
    end
    current = current[part]
  end
  return current
end

local function called(path, ...)
  local target = resolved(path)
  if type(target) ~= "function" then
    return "missing"
  end
  return packed(pcall(target, ...))
end

local function characterKey()
  local firstName, surname = UnitName("player")
  return tostring(firstName) .. " " .. tostring(surname)
end

local function keepEarlierReadings(earlier)
  if type(earlier) ~= "table" then
    return
  end
  for _, name in ipairs(KEPT_READINGS) do
    if results[name] == nil and earlier[name] ~= nil then
      results[name] = earlier[name]
    end
  end
end

local function attachToSavedVariables()
  if type(UpgradinatorProbeDB) ~= "table" then
    UpgradinatorProbeDB = { probeVersion = PROBE_VERSION, characters = {} }
  elseif UpgradinatorProbeDB.probeVersion ~= PROBE_VERSION then
    UpgradinatorProbeDB = { probeVersion = PROBE_VERSION, characters = {}, recipeSamples = UpgradinatorProbeDB.recipeSamples }
  end
  UpgradinatorProbeDB.recipeSamples = UpgradinatorProbeDB.recipeSamples or {}
  keepEarlierReadings(UpgradinatorProbeDB.characters[characterKey()])
  UpgradinatorProbeDB.characters[characterKey()] = results
end

local function character()
  local firstName, surname = UnitName("player")
  return {
    name = firstName,
    surname = surname or false,
    level = UnitLevel("player"),
    class = packed(UnitClass("player"))
  }
end

local function chosenEntryId(node)
  if node.activeEntry and node.activeEntry.entryID then
    return node.activeEntry.entryID
  end
  if node.entryIDs and node.entryIDs[1] then
    return node.entryIDs[1]
  end
  return nil
end

local function entrySpell(configId, entryId)
  local entry = C_Traits.GetEntryInfo(configId, entryId)
  if not entry or not entry.definitionID then
    return { entryId = entryId, entry = flat(entry) }
  end
  local definition = C_Traits.GetDefinitionInfo(entry.definitionID)
  local spellId = false
  local spellName = false
  if definition and definition.spellID then
    spellId = definition.spellID
    spellName = C_Spell.GetSpellName(definition.spellID) or false
  end
  return {
    entryId = entryId,
    maxRanks = entry.maxRanks,
    spellId = spellId,
    spellName = spellName,
    descriptionAtRank1 = called("C_Traits.GetTraitDescription", entryId, 1),
    descriptionAtMaxRank = called("C_Traits.GetTraitDescription", entryId, entry.maxRanks or 1)
  }
end

local function traitNode(configId, nodeId)
  local node = C_Traits.GetNodeInfo(configId, nodeId)
  local entryId = chosenEntryId(node)
  local spell = false
  if entryId then
    spell = entrySpell(configId, entryId)
  end
  return {
    id = nodeId,
    ranksPurchased = node.ranksPurchased,
    currentRank = node.currentRank,
    maxRanks = node.maxRanks,
    posX = node.posX,
    posY = node.posY,
    entryCount = #(node.entryIDs or {}),
    spell = spell
  }
end

local function treeCurrencies(configId, treeId)
  local currencies = {}
  for index, currency in ipairs(C_Traits.GetTreeCurrencyInfo(configId, treeId, false) or {}) do
    currencies[index] = flat(currency)
  end
  return currencies
end

local function traitTree(treeId, configId)
  local nodes = {}
  for index, nodeId in ipairs(C_Traits.GetTreeNodes(treeId)) do
    local succeeded, outcome = pcall(traitNode, configId, nodeId)
    if succeeded then
      nodes[index] = outcome
    else
      nodes[index] = { id = nodeId, error = tostring(outcome) }
    end
  end
  local currenciesRead, currencies = pcall(treeCurrencies, configId, treeId)
  if not currenciesRead then
    currencies = { error = tostring(currencies) }
  end
  return { treeId = treeId, configId = configId, nodeCount = #nodes, nodes = nodes, currencies = currencies }
end

local function legacyTrees()
  local configId = C_Traits.GetConfigIDByTreeID(LEGACY_TREE_ID)
  local info = C_Traits.GetConfigInfo(configId)
  local trees = {}
  for index, treeId in ipairs(info.treeIDs) do
    trees[index] = traitTree(treeId, configId)
  end
  return { configId = configId, config = flat(info), treeIds = firstOf(info.treeIDs, SAMPLE_SIZE), trees = trees }
end

local function treeScan()
  local found = {}
  for treeId = TREE_SCAN_FIRST, TREE_SCAN_LAST do
    local succeeded, configId = pcall(C_Traits.GetConfigIDByTreeID, treeId)
    if succeeded and configId then
      local nodesRead, nodes = pcall(C_Traits.GetTreeNodes, treeId)
      local nodeCount = false
      if nodesRead and type(nodes) == "table" then
        nodeCount = #nodes
      end
      found[#found + 1] = { treeId = treeId, configId = configId, nodeCount = nodeCount }
    end
  end
  return found
end

local function columnOf(positionX)
  if positionX >= THIRD_COLUMN_FROM_X then
    return 3
  end
  if positionX >= SECOND_COLUMN_FROM_X then
    return 2
  end
  return 1
end

local function talentColumns(tree)
  local points = { 0, 0, 0 }
  local picked = {}
  for _, node in ipairs(tree.nodes) do
    local ranks = node.ranksPurchased or 0
    if ranks > 0 and node.posX then
      local column = columnOf(node.posX)
      points[column] = points[column] + ranks
      local name = "?"
      if node.spell and node.spell.spellName then
        name = node.spell.spellName
      end
      picked[#picked + 1] = name .. " " .. tostring(ranks)
    end
  end
  return { treeId = tree.treeId, configId = tree.configId, points = points, picked = picked, currencies = tree.currencies, nodes = tree.nodes }
end

local function talentGroup(group)
  local configId = C_SpecializationInfo.GetCombatConfigIDForSpecGroup(group)
  if not configId then
    return { configId = false }
  end
  local info = C_Traits.GetConfigInfo(configId)
  return talentColumns(traitTree(info.treeIDs[1], configId))
end

local function talentGroups()
  local groups = {
    active = C_SpecializationInfo.GetActiveSpecGroup(),
    count = called("GetNumSpecGroups"),
    activeConfigId = C_ClassTalents.GetActiveConfigID()
  }
  for group = 1, SPEC_GROUPS do
    local succeeded, outcome = pcall(talentGroup, group)
    if succeeded then
      groups[group] = outcome
    else
      groups[group] = { error = tostring(outcome) }
    end
  end
  return groups
end

local function loadouts()
  local specId = C_SpecializationInfo.GetSpecializationInfo(C_SpecializationInfo.GetSpecialization())
  local configs = {}
  for index, configId in ipairs(C_ClassTalents.GetConfigIDsBySpecID(specId) or {}) do
    local info = C_Traits.GetConfigInfo(configId)
    local name = false
    if info and info.name then
      name = info.name
    end
    configs[index] = { configId = configId, name = name }
  end
  return { specId = specId, configs = configs }
end

local function safely(check, ...)
  local succeeded, outcome = pcall(check, ...)
  if succeeded then
    return outcome
  end
  return { error = tostring(outcome) }
end

local function legacyItemStats(link)
  if type(GetItemStats) ~= "function" then
    return "missing"
  end
  local filled = {}
  local returned = GetItemStats(link, filled)
  if type(returned) == "table" then
    return flat(returned)
  end
  return flat(filled)
end

local function modernItemStats(link)
  if type(C_Item) ~= "table" or type(C_Item.GetItemStats) ~= "function" then
    return "missing"
  end
  return flat(C_Item.GetItemStats(link))
end

local function itemInfo(link)
  if type(C_Item) == "table" and type(C_Item.GetItemInfo) == "function" then
    return packed(C_Item.GetItemInfo(link))
  end
  return called("GetItemInfo", link)
end

local function linesOf(data)
  local lines = {}
  if type(data) ~= "table" or type(data.lines) ~= "table" then
    return lines
  end
  for index, line in ipairs(data.lines) do
    if index > TOOLTIP_LINES_LIMIT then
      break
    end
    lines[index] = { left = plain(line.leftText) or false, right = plain(line.rightText) or false }
  end
  return lines
end

local function tooltipLines(slot)
  if type(C_TooltipInfo) ~= "table" or type(C_TooltipInfo.GetInventoryItem) ~= "function" then
    return "missing"
  end
  return linesOf(C_TooltipInfo.GetInventoryItem("player", slot))
end

local function wornItem(slot)
  local link = GetInventoryItemLink("player", slot)
  if not link then
    return false
  end
  return {
    itemId = GetInventoryItemID("player", slot) or false,
    link = link,
    info = safely(itemInfo, link),
    legacyStats = safely(legacyItemStats, link),
    modernStats = safely(modernItemStats, link),
    tooltip = safely(tooltipLines, slot)
  }
end

local function wornItems()
  local items = {}
  for slot = WORN_SLOT_FIRST, WORN_SLOT_LAST do
    items[slot] = safely(wornItem, slot)
  end
  return items
end

local function ratingReadings(ratingName)
  local index = _G[ratingName]
  if type(index) ~= "number" then
    return "missing"
  end
  return { index = index, rating = called("GetCombatRating", index), bonus = called("GetCombatRatingBonus", index) }
end

local function buffNames()
  local names = {}
  if type(C_UnitAuras) ~= "table" or type(C_UnitAuras.GetBuffDataByIndex) ~= "function" then
    return "missing"
  end
  for index = 1, AURAS_LIMIT do
    local aura = C_UnitAuras.GetBuffDataByIndex("player", index)
    if not aura then
      break
    end
    names[index] = { name = aura.name or false, spellId = aura.spellId or false }
  end
  return names
end

local function hitReadings()
  return {
    level = UnitLevel("player"),
    hitModifier = called("GetHitModifier"),
    spellHitModifier = called("GetSpellHitModifier"),
    melee = safely(ratingReadings, "CR_HIT_MELEE"),
    ranged = safely(ratingReadings, "CR_HIT_RANGED"),
    spell = safely(ratingReadings, "CR_HIT_SPELL"),
    buffs = safely(buffNames)
  }
end

local function laterReads()
  record("wornItemsLater", wornItems)
  record("hitLater", hitReadings)
  print(CHAT_PREFIX .. "done. Log out or /reload to save it.")
end

local function rememberEvent(event, ...)
  results.questEvents = results.questEvents or {}
  if #results.questEvents < EVENTS_LIMIT then
    results.questEvents[#results.questEvents + 1] = { event = event, arguments = packed(...) }
  end
end

local function rememberTurnIn(questId, experience, money)
  results.questsTurnedIn = results.questsTurnedIn or {}
  results.questsTurnedIn[#results.questsTurnedIn + 1] = {
    questId = questId,
    experience = experience,
    money = money,
    flaggedCompletedNow = C_QuestLog.IsQuestFlaggedCompleted(questId)
  }
end

local function questItemLinks(kind, count)
  local links = {}
  for index = 1, count do
    links[index] = GetQuestItemLink(kind, index) or false
  end
  return links
end

local function questDialog()
  return {
    questId = GetQuestID(),
    title = GetTitleText(),
    choices = questItemLinks("choice", GetNumQuestChoices()),
    rewards = questItemLinks("reward", GetNumQuestRewards())
  }
end

local function recordQuestEvent(event, ...)
  if event == "QUEST_DETAIL" then
    record("questOffered", questDialog)
  elseif event == "QUEST_COMPLETE" then
    record("questTurnIn", questDialog)
  elseif event == "QUEST_TURNED_IN" then
    rememberTurnIn(...)
  end
end

local function functionNames(source)
  if type(source) ~= "table" then
    return type(source)
  end
  local names = {}
  for name, value in pairs(source) do
    if type(value) == "function" then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  return names
end

local function mailApi()
  local fullName = false
  if type(GetUnitName) == "function" then
    fullName = packed(GetUnitName("player", true))
  end
  return {
    SendMail = type(SendMail),
    C_Mail = functionNames(C_Mail),
    GetSendMailItem = type(GetSendMailItem),
    GetSendMailItemLink = type(GetSendMailItemLink),
    GetInboxHeaderInfo = type(GetInboxHeaderInfo),
    attachmentsMaxSend = ATTACHMENTS_MAX_SEND or false,
    attachmentsMaxReceive = ATTACHMENTS_MAX_RECEIVE or false,
    unitName = packed(UnitName("player")),
    fullName = fullName
  }
end

local function sendAttachments()
  local attachments = {}
  if type(GetSendMailItem) ~= "function" then
    return attachments
  end
  for index = 1, ATTACHMENTS_MAX_SEND or 12 do
    local name, itemId, _, count = GetSendMailItem(index)
    if name then
      local link = false
      if type(GetSendMailItemLink) == "function" then
        link = GetSendMailItemLink(index) or false
      end
      attachments[#attachments + 1] = { slot = index, name = name, itemId = itemId or false, count = count or false, link = link }
    end
  end
  return attachments
end

local function onSendMail(recipient, subject)
  results.sentMail = results.sentMail or {}
  local attachments = sendAttachments()
  results.sentMail[#results.sentMail + 1] = { at = time(), recipient = plain(recipient), hasSubject = subject ~= nil and subject ~= "", attachments = attachments }
  print(CHAT_PREFIX .. "saw a mail to " .. tostring(recipient) .. " with " .. #attachments .. " attachment(s). Now /reload.")
end

local function inboxHeaders()
  local headers = {}
  for index = 1, math.min(GetInboxNumItems(), INBOX_SAMPLE) do
    local _, _, sender, _, money, _, daysLeft, itemCount, wasRead = GetInboxHeaderInfo(index)
    local items = {}
    for attachment = 1, ATTACHMENTS_MAX_RECEIVE or 16 do
      local _, itemId, _, count = GetInboxItem(index, attachment)
      if itemId then
        items[#items + 1] = { itemId = itemId, count = count or false }
      end
    end
    headers[index] = { sender = plain(sender), money = money or false, daysLeft = daysLeft or false, itemCount = itemCount or false, wasRead = plain(wasRead), items = items }
  end
  return headers
end

local function race()
  local values = packed(UnitRace("player"))
  local raceInfo = "missing"
  if type(values[3]) == "number" then
    raceInfo = called("C_CreatureInfo.GetRaceInfo", values[3])
  end
  return { unitRace = values, raceInfo = raceInfo }
end

local function equipSlotOf(itemId)
  if type(C_Item) ~= "table" or type(C_Item.GetItemInfoInstant) ~= "function" then
    return "missing"
  end
  local _, _, _, equipSlot = C_Item.GetItemInfoInstant(itemId)
  return equipSlot or ""
end

local function isGearSlot(equipSlot)
  return equipSlot ~= "" and equipSlot ~= "INVTYPE_NON_EQUIP_IGNORE"
end

local function containerGear(bag, gear)
  local slots = C_Container.GetContainerNumSlots(bag) or 0
  for slot = 1, slots do
    if #gear >= GEAR_LIMIT then
      return
    end
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if type(info) == "table" and info.itemID then
      local equipSlot = equipSlotOf(info.itemID)
      if isGearSlot(equipSlot) then
        gear[#gear + 1] = { bag = bag, slot = slot, itemId = info.itemID, link = info.hyperlink or false, isBound = plain(info.isBound), quality = info.quality or false, equipSlot = equipSlot }
      end
    end
  end
end

local function gearIn(bags)
  local gear = {}
  local problems = {}
  for _, bag in ipairs(bags) do
    local succeeded, problem = pcall(containerGear, bag, gear)
    if not succeeded then
      problems[#problems + 1] = { bag = bag, error = tostring(problem) }
    end
  end
  return { bags = bags, gear = gear, problems = problems }
end

local function bagGear()
  local bags = {}
  for bag = 0, LAST_BAG do
    bags[#bags + 1] = bag
  end
  return gearIn(bags)
end

local function bankBags()
  local bagIndex = resolved("Enum.BagIndex")
  if type(bagIndex) == "table" and bagIndex.Bank then
    local bags = { bagIndex.Bank }
    for index = 1, BANK_BAGS do
      if bagIndex["BankBag_" .. index] then
        bags[#bags + 1] = bagIndex["BankBag_" .. index]
      end
    end
    return bags, "Enum.BagIndex"
  end
  local bags = { BANK_CONTAINER or -1 }
  for bag = FALLBACK_BANK_FIRST, FALLBACK_BANK_LAST do
    bags[#bags + 1] = bag
  end
  return bags, "fallback"
end

local function bankGear()
  local bags, source = bankBags()
  local reading = gearIn(bags)
  reading.source = source
  return reading
end

local function readBagsLater()
  bagReadScheduled = false
  record("bagGearLater", bagGear)
end

local function scheduleBagRead()
  if bagReadScheduled then
    return
  end
  bagReadScheduled = true
  C_Timer.After(BAG_READ_SECONDS, readBagsLater)
end

local function inboxGear()
  local gear = {}
  for index = 1, math.min(GetInboxNumItems(), INBOX_SAMPLE) do
    for attachment = 1, ATTACHMENTS_MAX_RECEIVE or 16 do
      local _, itemId = GetInboxItem(index, attachment)
      if itemId and #gear < GEAR_LIMIT then
        local equipSlot = equipSlotOf(itemId)
        if isGearSlot(equipSlot) then
          gear[#gear + 1] = { mail = index, attachment = attachment, itemId = itemId, link = called("GetInboxItemLink", index, attachment), equipSlot = equipSlot }
        end
      end
    end
  end
  return gear
end

local function rememberMailEvent(event, ...)
  results.mailEvents = results.mailEvents or {}
  if #results.mailEvents < EVENTS_LIMIT then
    results.mailEvents[#results.mailEvents + 1] = { event = event, at = time(), arguments = packed(...), sendSlotsFilled = #sendAttachments() }
  end
  if event == "MAIL_INBOX_UPDATE" then
    record("inbox", inboxHeaders)
    record("inboxGear", inboxGear)
  end
end

local function spellKnowledge(spellId)
  return {
    isPlayerSpell = called("IsPlayerSpell", spellId),
    isSpellKnown = called("IsSpellKnown", spellId),
    spellBookKnown = called("C_SpellBook.IsSpellKnown", spellId)
  }
end

local function weaponSkills()
  local spells = {}
  for spellId, name in pairs(WEAPON_SPELLS) do
    spells[name] = { spellId = spellId, known = spellKnowledge(spellId) }
  end
  return {
    attackBothHands = called("UnitAttackBothHands", "player"),
    spells = spells,
    globals = {
      GetNumSkillLines = type(resolved("GetNumSkillLines")),
      GetSkillLineInfo = type(resolved("GetSkillLineInfo")),
      GetWeaponSkill = type(resolved("GetWeaponSkill"))
    },
    skillLine = functionNames(resolved("C_SkillLine"))
  }
end

local function merchantsFavor()
  return called("C_CurrencyInfo.GetCurrencyInfo", MERCHANTS_FAVOR)
end

local function npcIdOf(unit)
  local guid = UnitGUID(unit)
  if type(guid) ~= "string" then
    return false
  end
  return tonumber(string.match(guid, "^%a+%-%d+%-%d+%-%d+%-%d+%-(%d+)")) or false
end

local function requiresLines(index)
  if type(C_TooltipInfo) ~= "table" or type(C_TooltipInfo.GetMerchantItem) ~= "function" then
    return "missing"
  end
  local data = C_TooltipInfo.GetMerchantItem(index)
  local lines = {}
  if type(data) ~= "table" or type(data.lines) ~= "table" then
    return lines
  end
  for _, line in ipairs(data.lines) do
    if type(line.leftText) == "string" and string.find(line.leftText, "Requires", 1, true) then
      lines[#lines + 1] = line.leftText
    end
  end
  return lines
end

local function merchantCosts(index)
  if type(GetMerchantItemCostInfo) ~= "function" then
    return "missing"
  end
  local count = GetMerchantItemCostInfo(index) or 0
  local costs = {}
  for costIndex = 1, count do
    costs[costIndex] = called("GetMerchantItemCostItem", index, costIndex)
  end
  return { count = count, items = costs }
end

local function merchantItemInfo(index)
  if type(C_MerchantFrame) == "table" and type(C_MerchantFrame.GetItemInfo) == "function" then
    return { source = "C_MerchantFrame", info = called("C_MerchantFrame.GetItemInfo", index) }
  end
  return { source = "GetMerchantItemInfo", info = called("GetMerchantItemInfo", index) }
end

local function merchantItem(index)
  return {
    index = index,
    link = called("GetMerchantItemLink", index),
    info = safely(merchantItemInfo, index),
    costs = safely(merchantCosts, index),
    requires = safely(requiresLines, index)
  }
end

local function merchant()
  local count = 0
  if type(GetMerchantNumItems) == "function" then
    count = GetMerchantNumItems() or 0
  end
  local items = {}
  for index = 1, math.min(count, MERCHANT_ITEMS_LIMIT) do
    items[index] = safely(merchantItem, index)
  end
  return { npcId = npcIdOf("npc"), name = packed(UnitName("npc")), itemCount = count, items = items, favor = safely(merchantsFavor) }
end

local function rememberMerchant(listName)
  results[listName] = results[listName] or {}
  if #results[listName] >= MERCHANTS_LIMIT then
    return
  end
  local reading = safely(merchant)
  results[listName][#results[listName] + 1] = reading
  if listName == "merchants" and type(reading.itemCount) == "number" then
    print(CHAT_PREFIX .. "read a vendor with " .. reading.itemCount .. " item(s).")
  end
end

local function isRuleQuestion(name)
  for _, prefix in ipairs(RULE_QUESTION_PREFIXES) do
    if string.sub(name, 1, #prefix) == prefix then
      return true
    end
  end
  return false
end

local function ruleCalls()
  local calls = {}
  for _, tableName in ipairs({ "C_PlayerInfo", "C_GameRules" }) do
    local source = resolved(tableName)
    if type(source) == "table" then
      for name, value in pairs(source) do
        local aboutRuleset = string.find(name, "SelfFound", 1, true) or string.find(name, "Hardcore", 1, true)
        if type(value) == "function" and aboutRuleset and isRuleQuestion(name) then
          calls[tableName .. "." .. name] = packed(pcall(value))
        end
      end
    end
  end
  return calls
end

local function gameRules()
  local rules = {}
  local ruleEnum = resolved("Enum.GameRule")
  if type(ruleEnum) == "table" then
    for name, value in pairs(ruleEnum) do
      rules[name] = { value = value, active = called("C_GameRules.IsGameRuleActive", value) }
    end
  end
  return { rules = rules, gameRulesFunctions = functionNames(resolved("C_GameRules")), selfFoundAndHardcore = ruleCalls() }
end

local function openProfessionName()
  local info = C_TradeSkillUI.GetBaseProfessionInfo()
  if type(info) == "table" and type(info.professionName) == "string" and info.professionName ~= "" then
    return info.professionName
  end
  return nil
end

local function recipeSample()
  local learned = {}
  local unlearned = {}
  for _, recipeId in ipairs(C_TradeSkillUI.GetAllRecipeIDs() or {}) do
    local info = C_TradeSkillUI.GetRecipeInfo(recipeId)
    if type(info) == "table" then
      local entry = { recipeId = recipeId, skillLineAbilityId = info.skillLineAbilityID or false }
      if info.learned and #learned < RECIPE_SAMPLE then
        learned[#learned + 1] = entry
      elseif not info.learned and #unlearned < RECIPE_SAMPLE then
        unlearned[#unlearned + 1] = entry
      end
    end
    if #learned >= RECIPE_SAMPLE and #unlearned >= RECIPE_SAMPLE then
      break
    end
  end
  return { learned = learned, unlearned = unlearned }
end

local function storeRecipeSample()
  local professionName = openProfessionName()
  if professionName == nil then
    return
  end
  local sample = recipeSample()
  if #sample.learned == 0 and #sample.unlearned == 0 then
    return
  end
  local samples = UpgradinatorProbeDB.recipeSamples
  local isNew = samples[characterKey()] == nil or samples[characterKey()][professionName] == nil
  samples[characterKey()] = samples[characterKey()] or {}
  samples[characterKey()][professionName] = sample
  if isNew then
    print(CHAT_PREFIX .. "noted " .. professionName .. " recipes. /reload to test them.")
  end
end

local function rememberRecipeSample()
  if recipeReads >= RECIPE_READS_LIMIT then
    return
  end
  recipeReads = recipeReads + 1
  local succeeded, problem = pcall(storeRecipeSample)
  if not succeeded then
    results.recipeSampleError = tostring(problem)
  end
end

local function storedRecipeChecks(sample)
  local checks = {}
  for _, kind in ipairs({ "learned", "unlearned" }) do
    for _, entry in ipairs(sample[kind] or {}) do
      checks[#checks + 1] = { kind = kind, recipeId = entry.recipeId, skillLineAbilityId = entry.skillLineAbilityId, known = spellKnowledge(entry.recipeId) }
    end
  end
  return checks
end

local function recipeKnowledge()
  local apprentice = {}
  for index, spellId in ipairs(APPRENTICE_RECIPE_SPELLS) do
    apprentice[index] = { spellId = spellId, known = spellKnowledge(spellId) }
  end
  local stored = {}
  local samples = UpgradinatorProbeDB.recipeSamples[characterKey()]
  if type(samples) == "table" then
    for professionName, sample in pairs(samples) do
      stored[professionName] = storedRecipeChecks(sample)
    end
  end
  return { apprentice = apprentice, stored = stored }
end

local function filterIsOn(value)
  if value and value ~= 0 then
    return 1
  end
  return 0
end

local function trainerFilters()
  local filters = {}
  for _, name in ipairs(TRAINER_FILTERS) do
    filters[name] = filterIsOn(GetTrainerServiceTypeFilter(name))
  end
  return filters
end

local function setTrainerFilters(filters)
  for _, name in ipairs(TRAINER_FILTERS) do
    SetTrainerServiceTypeFilter(name, filters[name])
  end
end

local function trainerService(index)
  return {
    index = index,
    info = called("GetTrainerServiceInfo", index),
    levelReq = called("GetTrainerServiceLevelReq", index),
    skillReq = called("GetTrainerServiceSkillReq", index),
    cost = called("GetTrainerServiceCost", index)
  }
end

local function trainerServices()
  local count = GetNumTrainerServices() or 0
  local services = {}
  for index = 1, math.min(count, TRAINER_SERVICES_LIMIT) do
    services[index] = safely(trainerService, index)
  end
  return { count = count, services = services }
end

local function trainer()
  local reading = {
    npcId = npcIdOf("npc"),
    name = packed(UnitName("npc")),
    api = { GetNumTrainerServices = type(resolved("GetNumTrainerServices")), C_Trainer = functionNames(resolved("C_Trainer")) }
  }
  if type(GetNumTrainerServices) ~= "function" then
    return reading
  end
  local canFilter = type(GetTrainerServiceTypeFilter) == "function" and type(SetTrainerServiceTypeFilter) == "function"
  local before = nil
  if canFilter then
    before = trainerFilters()
    reading.filtersBefore = before
    setTrainerFilters({ available = 1, unavailable = 1, used = 1 })
  end
  local succeeded, services = pcall(trainerServices)
  if canFilter then
    setTrainerFilters(before)
    reading.filtersAfter = trainerFilters()
  end
  if succeeded then
    reading.services = services
  else
    reading.services = { error = tostring(services) }
  end
  return reading
end

local function rememberTrainer()
  results.trainers = results.trainers or {}
  if readingTrainer or trainerReads >= TRAINER_READS_PER_WINDOW or #results.trainers >= TRAINER_WINDOWS_LIMIT then
    return
  end
  readingTrainer = true
  trainerReads = trainerReads + 1
  local reading = safely(trainer)
  readingTrainer = false
  results.trainers[#results.trainers + 1] = reading
  if type(reading.services) == "table" and type(reading.services.count) == "number" then
    print(CHAT_PREFIX .. "read a trainer with " .. reading.services.count .. " service(s).")
  end
end

local function talentReading(event)
  return { event = event, at = time(), activeConfigId = called("C_ClassTalents.GetActiveConfigID"), hit = safely(hitReadings) }
end

local function rememberTalentEvent(event)
  results.talentEvents = results.talentEvents or {}
  results.talentEventsLater = results.talentEventsLater or {}
  if #results.talentEvents >= EVENTS_LIMIT then
    return
  end
  results.talentEvents[#results.talentEvents + 1] = talentReading(event)
  local function readLater()
    if #results.talentEventsLater < EVENTS_LIMIT then
      results.talentEventsLater[#results.talentEventsLater + 1] = talentReading(event)
    end
  end
  C_Timer.After(DELAY_SECONDS, readLater)
end

local function professionSkills()
  if type(GetProfessions) ~= "function" or type(GetProfessionInfo) ~= "function" then
    return "missing"
  end
  local indexes = packed(GetProfessions())
  local skills = {}
  for position = 1, indexes.n do
    if type(indexes[position]) == "number" then
      local name, _, rank, maxRank = GetProfessionInfo(indexes[position])
      skills[#skills + 1] = { name = name or false, rank = rank or false, maxRank = maxRank or false }
    end
  end
  return skills
end

local function isTradeSkillSpell(spellId)
  if type(C_TradeSkillUI) ~= "table" or type(C_TradeSkillUI.GetRecipeInfo) ~= "function" then
    return false
  end
  local succeeded, info = pcall(C_TradeSkillUI.GetRecipeInfo, spellId)
  return succeeded and info ~= nil
end

local function rememberCraft(entry)
  results.craftLog = results.craftLog or {}
  if #results.craftLog >= CRAFT_LOG_LIMIT then
    return
  end
  local skills = safely(professionSkills)
  entry.at = time()
  entry.before = lastProfessionSkills
  entry.after = skills
  lastProfessionSkills = skills
  results.craftLog[#results.craftLog + 1] = entry
end

local function onSpellcast(unit, _, spellId)
  if unit == "player" and isTradeSkillSpell(spellId) then
    rememberCraft({ kind = "cast", spellId = spellId })
  end
end

local function wornLinks()
  local links = {}
  for slot = WORN_SLOT_FIRST, WORN_SLOT_LAST do
    links[slot] = GetInventoryItemLink("player", slot) or false
  end
  return links
end

local function addReading(listName, limit, reading)
  local readings = results[listName] or {}
  if #readings >= limit then
    table.remove(readings, 1)
  end
  readings[#readings + 1] = reading
  results[listName] = readings
end

local function rememberGearEvent(event, ...)
  if event == "UNIT_INVENTORY_CHANGED" and ... ~= "player" then
    return
  end
  addReading("gearEvents", GEAR_EVENTS_LIMIT, { event = event, at = GetTime(), arguments = packed(...), links = safely(wornLinks) })
end

local function listShape(shown, total, entryAt)
  local shape = { shown = shown, total = total or false, entries = 0, headers = 0, folded = 0 }
  for index = 1, shown do
    local entry = entryAt(index)
    if entry and entry.isHeader then
      shape.headers = shape.headers + 1
      if entry.isCollapsed then
        shape.folded = shape.folded + 1
      end
    elseif entry then
      shape.entries = shape.entries + 1
    end
  end
  return shape
end

local function questListShape()
  local shown, total = C_QuestLog.GetNumQuestLogEntries()
  return listShape(shown, total, C_QuestLog.GetInfo)
end

local function factionListShape()
  return listShape(C_Reputation.GetNumFactions(), nil, C_Reputation.GetFactionDataByIndex)
end

local function shapeText(shape)
  if shape.error then
    return "unreadable"
  end
  return shape.entries .. "/" .. shape.folded
end

local function rememberLists()
  local quests = safely(questListShape)
  local factions = safely(factionListShape)
  local text = shapeText(quests) .. " " .. shapeText(factions)
  if text ~= lastListRead then
    lastListRead = text
    addReading("listReads", LIST_READS_LIMIT, { at = GetTime(), quests = quests, factions = factions })
  end
end

local function delayedSnapshot()
  C_Timer.NewTicker(LIST_READ_SECONDS, rememberLists)
  record("wornItemsDelayed", wornItems)
  C_Timer.After(SECOND_READ_SECONDS, laterReads)
  record("legacyDelayed", legacyTrees)
  record("talentGroupsDelayed", talentGroups)
  record("loadoutsDelayed", loadouts)
  record("treeScanDelayed", treeScan)
  record("hitDelayed", hitReadings)
  record("bagGear", bagGear)
  record("weaponSkillsDelayed", weaponSkills)
  record("recipesDelayed", recipeKnowledge)
  record("gameRulesDelayed", gameRules)
  lastProfessionSkills = safely(professionSkills)
end

local function scheduleDelayedSnapshot()
  if delayedSnapshotScheduled then
    return
  end
  delayedSnapshotScheduled = true
  C_Timer.After(DELAY_SECONDS, delayedSnapshot)
end

local function onEvent(_, event, ...)
  if event == "PLAYER_LOGIN" then
    attachToSavedVariables()
    record("character", character)
    record("legacyAtLogin", legacyTrees)
    record("wornItemsAtLogin", wornItems)
    record("mailApi", mailApi)
    record("race", race)
    record("weaponSkills", weaponSkills)
    record("merchantsFavor", merchantsFavor)
    record("gameRules", gameRules)
    record("recipesAtLogin", recipeKnowledge)
    print(CHAT_PREFIX .. "version " .. PROBE_VERSION .. ". Open your bags, bank, mailbox, a profession, a trainer and a camp vendor, switch talent group, then /reload.")
  elseif event == "PLAYER_ENTERING_WORLD" then
    scheduleDelayedSnapshot()
  elseif GEAR_EVENTS[event] then
    rememberGearEvent(event, ...)
  elseif MAIL_EVENTS[event] then
    rememberMailEvent(event, ...)
  elseif event == "BAG_UPDATE_DELAYED" then
    scheduleBagRead()
  elseif event == "BANKFRAME_OPENED" then
    record("bankGear", bankGear)
  elseif event == "MERCHANT_SHOW" then
    merchantUpdatePending = true
    rememberMerchant("merchants")
  elseif event == "MERCHANT_UPDATE" then
    if merchantUpdatePending then
      merchantUpdatePending = false
      rememberMerchant("merchantsAfterUpdate")
    end
  elseif event == "TRADE_SKILL_LIST_UPDATE" then
    rememberRecipeSample()
  elseif event == "TRAINER_SHOW" then
    trainerReads = 0
    rememberTrainer()
  elseif event == "TRAINER_UPDATE" then
    rememberTrainer()
  elseif TALENT_EVENTS[event] then
    rememberTalentEvent(event)
  elseif event == "UNIT_SPELLCAST_SUCCEEDED" then
    onSpellcast(...)
  elseif event == "CHAT_MSG_SKILL" then
    rememberCraft({ kind = "skill", text = plain((...)) })
  else
    rememberEvent(event, ...)
    recordQuestEvent(event, ...)
  end
end

local function listenTo(event)
  local succeeded, problem = pcall(frame.RegisterEvent, frame, event)
  if not succeeded then
    results.rejectedEvents[event] = tostring(problem)
  end
end

frame:SetScript("OnEvent", onEvent)
for _, event in ipairs(LISTENED_EVENTS) do
  listenTo(event)
end

results.sendMailHooks = {}
if type(SendMail) == "function" then
  results.sendMailHooks.global = pcall(hooksecurefunc, "SendMail", onSendMail)
end
if type(C_Mail) == "table" and type(C_Mail.SendMail) == "function" then
  results.sendMailHooks.cMail = pcall(hooksecurefunc, C_Mail, "SendMail", onSendMail)
end

UpgradinatorProbeTools = {
  CHAT_PREFIX = CHAT_PREFIX,
  called = called,
  flat = flat,
  isSecret = isSecret,
  linesOf = linesOf,
  modernItemStats = modernItemStats,
  plain = plain,
  resolved = resolved,
  safely = safely,
  talentColumns = talentColumns,
  traitTree = traitTree
}
