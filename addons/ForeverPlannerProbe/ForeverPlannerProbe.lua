local PROBE_VERSION = "0.7.0"
local WORN_SLOT_FIRST = 1
local WORN_SLOT_LAST = 19
local TOOLTIP_LINES_LIMIT = 30
local SECOND_READ_SECONDS = 12
local SAMPLE_SIZE = 25
local EVENTS_LIMIT = 40
local DELAY_SECONDS = 5
local LEGACY_TREE_ID = 1188
local TREE_SCAN_FIRST = 1000
local TREE_SCAN_LAST = 1400
local SPEC_GROUPS = 2
local SECOND_COLUMN_FROM_X = 4000
local THIRD_COLUMN_FROM_X = 8000
local LISTENED_EVENTS = {
  "PLAYER_LOGIN",
  "PLAYER_ENTERING_WORLD",
  "QUEST_DETAIL",
  "QUEST_COMPLETE",
  "QUEST_ACCEPTED",
  "QUEST_TURNED_IN",
  "MAIL_SHOW",
  "MAIL_INBOX_UPDATE",
  "MAIL_CLOSED",
  "MAIL_SEND_INFO_UPDATE",
  "MAIL_SEND_SUCCESS",
  "MAIL_FAILED"
}
local MAIL_EVENTS = {
  MAIL_SHOW = true,
  MAIL_INBOX_UPDATE = true,
  MAIL_CLOSED = true,
  MAIL_SEND_INFO_UPDATE = true,
  MAIL_SEND_SUCCESS = true,
  MAIL_FAILED = true
}
local INBOX_SAMPLE = 10

local results = { probeVersion = PROBE_VERSION, rejectedEvents = {}, loadedAt = time() }
local frame = CreateFrame("Frame")
local delayedSnapshotScheduled = false

local function plain(value)
  if type(value) == "function" or type(value) == "userdata" then
    return type(value)
  end
  return value
end

local function flat(source)
  if type(source) ~= "table" then
    return plain(source)
  end
  local copy = {}
  for name, value in pairs(source) do
    if type(value) == "table" then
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

local function attachToSavedVariables()
  if type(ForeverPlannerProbeDB) ~= "table" or ForeverPlannerProbeDB.probeVersion ~= PROBE_VERSION then
    ForeverPlannerProbeDB = { probeVersion = PROBE_VERSION, characters = {} }
  end
  local firstName, surname = UnitName("player")
  ForeverPlannerProbeDB.characters[tostring(firstName) .. " " .. tostring(surname)] = results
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
  return { entryId = entryId, maxRanks = entry.maxRanks, spellId = spellId, spellName = spellName }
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
  return { treeId = tree.treeId, configId = tree.configId, points = points, picked = picked, currencies = tree.currencies }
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

local function tooltipLines(slot)
  if type(C_TooltipInfo) ~= "table" or type(C_TooltipInfo.GetInventoryItem) ~= "function" then
    return "missing"
  end
  local data = C_TooltipInfo.GetInventoryItem("player", slot)
  local lines = {}
  if type(data) ~= "table" or type(data.lines) ~= "table" then
    return lines
  end
  for index, line in ipairs(data.lines) do
    if index > TOOLTIP_LINES_LIMIT then
      break
    end
    lines[index] = { left = line.leftText or false, right = line.rightText or false }
  end
  return lines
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

local function mentionsHit(text)
  return type(text) == "string" and string.find(string.lower(text), "hit") ~= nil
end

local function traitDescription(entryId, rank)
  if type(C_Traits.GetTraitDescription) ~= "function" then
    return "missing"
  end
  return C_Traits.GetTraitDescription(entryId, rank) or false
end

local function spellDescription(spellId)
  if type(C_Spell.GetSpellDescription) ~= "function" then
    return "missing"
  end
  return C_Spell.GetSpellDescription(spellId) or false
end

local function talentDefinition(details, configId, entryId)
  local entry = C_Traits.GetEntryInfo(configId, entryId)
  if not entry or not entry.definitionID then
    return
  end
  local definition = C_Traits.GetDefinitionInfo(entry.definitionID)
  details.definition = flat(definition)
  details.entryMaxRanks = entry.maxRanks
  details.descriptionAtRank1 = safely(traitDescription, entryId, 1)
  details.descriptionAtMaxRank = safely(traitDescription, entryId, entry.maxRanks or 1)
  if definition and definition.spellID then
    details.spellName = C_Spell.GetSpellName(definition.spellID) or false
    details.spellDescription = safely(spellDescription, definition.spellID)
  end
  details.mentionsHit = mentionsHit(details.spellDescription) or mentionsHit(details.descriptionAtRank1) or mentionsHit(details.descriptionAtMaxRank)
end

local function talentNodeDetails(configId, nodeId)
  local node = C_Traits.GetNodeInfo(configId, nodeId)
  local entryId = chosenEntryId(node)
  local details = {
    id = nodeId,
    ranksPurchased = node.ranksPurchased,
    maxRanks = node.maxRanks,
    posX = node.posX,
    entryCount = #(node.entryIDs or {}),
    entryId = entryId or false
  }
  if entryId then
    talentDefinition(details, configId, entryId)
  end
  return details
end

local function activeTalentNodes()
  local configId = C_ClassTalents.GetActiveConfigID()
  local info = C_Traits.GetConfigInfo(configId)
  local nodes = {}
  for index, nodeId in ipairs(C_Traits.GetTreeNodes(info.treeIDs[1])) do
    nodes[index] = safely(talentNodeDetails, configId, nodeId)
  end
  return { configId = configId, nodes = nodes }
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
  for index = 1, EVENTS_LIMIT do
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
    paperDollFunctions = functionNames(C_PaperDollInfo),
    buffs = safely(buffNames)
  }
end

local function hitStatsOf(link)
  local hits = {}
  for name, value in pairs(C_Item.GetItemStats(link) or {}) do
    if string.find(name, "HIT") then
      hits[name] = value
    end
  end
  return hits
end

local function hitTooltipLines(slot)
  local lines = {}
  local data = C_TooltipInfo.GetInventoryItem("player", slot)
  if type(data) ~= "table" or type(data.lines) ~= "table" then
    return lines
  end
  for _, line in ipairs(data.lines) do
    if mentionsHit(line.leftText) then
      lines[#lines + 1] = line.leftText
    end
  end
  return lines
end

local function gearHit()
  local slots = {}
  for slot = WORN_SLOT_FIRST, WORN_SLOT_LAST do
    local link = GetInventoryItemLink("player", slot)
    if link then
      local stats = safely(hitStatsOf, link)
      local lines = safely(hitTooltipLines, slot)
      if next(stats) or next(lines) then
        slots[slot] = { link = link, stats = stats, tooltip = lines }
      end
    end
  end
  return slots
end

local function laterReads()
  record("wornItemsLater", wornItems)
  record("hitLater", hitReadings)
  record("gearHitLater", gearHit)
  print("|cff33ff99Upgradinator probe:|r done. Log out or /reload to save it.")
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
  print("|cff33ff99Upgradinator probe:|r saw a mail to " .. tostring(recipient) .. " with " .. #attachments .. " attachment(s). Now /reload.")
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

local function rememberMailEvent(event, ...)
  results.mailEvents = results.mailEvents or {}
  if #results.mailEvents < EVENTS_LIMIT then
    results.mailEvents[#results.mailEvents + 1] = { event = event, at = time(), arguments = packed(...), sendSlotsFilled = #sendAttachments() }
  end
  if event == "MAIL_INBOX_UPDATE" then
    record("inbox", inboxHeaders)
  end
end

local function delayedSnapshot()
  record("wornItemsDelayed", wornItems)
  C_Timer.After(SECOND_READ_SECONDS, laterReads)
  record("legacyDelayed", legacyTrees)
  record("talentGroupsDelayed", talentGroups)
  record("loadoutsDelayed", loadouts)
  record("treeScanDelayed", treeScan)
  record("talentNodesDelayed", activeTalentNodes)
  record("hitDelayed", hitReadings)
  record("gearHitDelayed", gearHit)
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
    print("|cff33ff99Upgradinator probe " .. PROBE_VERSION .. ":|r collecting. Wait for the done message, then log out or /reload.")
  elseif event == "PLAYER_ENTERING_WORLD" then
    scheduleDelayedSnapshot()
  elseif MAIL_EVENTS[event] then
    rememberMailEvent(event, ...)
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
