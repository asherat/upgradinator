local ADDON_VERSION = "0.9.0"
local DATA_VERSION = 1
local REFRESH_DELAY_SECONDS = 5
local CHANGE_DELAY_SECONDS = 2
local TALENT_DELAY_SECONDS = 5
local NOT_GEAR = { [""] = true, INVTYPE_NON_EQUIP_IGNORE = true, INVTYPE_BAG = true, INVTYPE_QUIVER = true }
local LEGACY_TREE_ID = 1188
local WEAPON_SPELL_IDS = { 196, 197, 198, 199, 200, 201, 202, 227, 264, 266, 1180, 2567, 5009, 5011, 15590 }
local SECOND_COLUMN_FROM_X = 4000
local THIRD_COLUMN_FROM_X = 8000
local FIRST_SAVE_MESSAGE = "|cff33ff99Upgradinator|r saved %s. /reload or log out, then press Refresh on the website."
local SLOT_NAMES = {
  "HEAD", "NECK", "SHOULDER", "SHIRT", "CHEST", "WAIST", "LEGS", "FEET", "WRIST", "HANDS",
  "FINGER_1", "FINGER_2", "TRINKET_1", "TRINKET_2", "BACK", "MAIN_HAND", "OFF_HAND", "RANGED", "TABARD"
}
local GAME_RULES = {
  pvp = "PvPRuleset",
  hardcore = "HardcoreRuleset",
  roleplay = "RPRuleset",
  selfFound = "SelfFoundAllowed"
}
local LISTENED_EVENTS = {
  "PLAYER_LOGIN",
  "PLAYER_ENTERING_WORLD",
  "PLAYER_EQUIPMENT_CHANGED",
  "PLAYER_MONEY",
  "PLAYER_LEVEL_UP",
  "TRAIT_CONFIG_UPDATED",
  "ACTIVE_TALENT_GROUP_CHANGED",
  "ACTIVE_COMBAT_CONFIG_CHANGED",
  "SKILL_LINES_CHANGED",
  "NEW_RECIPE_LEARNED",
  "TRADE_SKILL_LIST_UPDATE",
  "QUEST_LOG_UPDATE",
  "UPDATE_FACTION",
  "QUEST_TURNED_IN",
  "BAG_UPDATE_DELAYED",
  "BANKFRAME_OPENED",
  "BANKFRAME_CLOSED",
  "PLAYERBANKSLOTS_CHANGED",
  "MAIL_SHOW",
  "MAIL_INBOX_UPDATE",
  "MAIL_CLOSED",
  "MAIL_SEND_SUCCESS",
  "MAIL_FAILED"
}
local SENT_MAIL_KEEP_SECONDS = 30 * 24 * 60 * 60

local frame = CreateFrame("Frame")
local current = nil
local refreshScheduled = false
local questLogScheduled = false
local reputationsScheduled = false
local equipmentDetailsScheduled = false
local latestReads = {}
local rejectedEvents = {}
local isNewCharacter = false
local bankOpen = false
local mailOpen = false
local pendingSend = nil

local function characterKey()
  local firstName, surname = UnitName("player")
  if surname and surname ~= "" then
    return firstName .. "-" .. surname
  end
  return firstName
end

local function isAnotherCharacter(record)
  if type(record) ~= "table" or type(record.character) ~= "table" then
    return false
  end
  local savedGuid = record.character.guid
  local guid = UnitGUID("player")
  return savedGuid ~= nil and guid ~= nil and savedGuid ~= guid
end

local function attachToSavedVariables()
  if type(UpgradinatorDB) ~= "table" or UpgradinatorDB.dataVersion ~= DATA_VERSION then
    UpgradinatorDB = { dataVersion = DATA_VERSION, characters = {} }
  end
  UpgradinatorDB.addonVersion = ADDON_VERSION
  UpgradinatorDB.rejectedEvents = rejectedEvents
  UpgradinatorDB.failedReads = {}
  local key = characterKey()
  if isAnotherCharacter(UpgradinatorDB.characters[key]) then
    UpgradinatorDB.characters[key] = nil
  end
  isNewCharacter = UpgradinatorDB.characters[key] == nil
  UpgradinatorDB.characters[key] = UpgradinatorDB.characters[key] or {}
  current = UpgradinatorDB.characters[key]
end

local function read(field, reader)
  local succeeded, value = pcall(reader)
  if succeeded then
    UpgradinatorDB.failedReads[field] = nil
    return value
  end
  UpgradinatorDB.failedReads[field] = tostring(value)
  return nil
end

local function save(field, value)
  if value ~= nil then
    current[field] = value
    current.savedAt = time()
  end
end

local function update(field, reader)
  save(field, read(field, reader))
end

local function identity()
  local firstName, surname = UnitName("player")
  local className, classFile = UnitClass("player")
  local factionGroup, factionName = UnitFactionGroup("player")
  local raceName, _, raceId = UnitRace("player")
  return {
    name = firstName,
    surname = surname or "",
    guid = UnitGUID("player"),
    className = className,
    classFile = classFile,
    raceName = raceName,
    raceId = raceId,
    factionGroup = factionGroup,
    factionName = factionName
  }
end

local function level()
  local value = UnitLevel("player")
  if value and value > 0 then
    return value
  end
  return nil
end

local function gameRules()
  local active = {}
  for name, ruleName in pairs(GAME_RULES) do
    local rule = Enum.GameRule[ruleName]
    if rule then
      active[name] = C_GameRules.IsGameRuleActive(rule) == true
    end
  end
  return active
end

local function money()
  return GetMoney()
end

local function equipment()
  local slots = {}
  local found = 0
  for slot, slotName in ipairs(SLOT_NAMES) do
    local link = GetInventoryItemLink("player", slot)
    if link then
      slots[slotName] = link
      found = found + 1
    end
  end
  if found == 0 then
    return nil
  end
  return slots
end

local function equipmentIcons()
  local icons = {}
  local found = 0
  for slot, slotName in ipairs(SLOT_NAMES) do
    local icon = GetInventoryItemTexture("player", slot)
    if type(icon) == "number" then
      icons[slotName] = icon
      found = found + 1
    end
  end
  if found == 0 then
    return nil
  end
  return icons
end

local function itemDetails(link)
  local name, _, quality, itemLevel, requiredLevel, itemType, itemSubType, _, equipLocation = C_Item.GetItemInfo(link)
  if not name then
    return nil
  end
  local stats = {}
  for statKey, amount in pairs(C_Item.GetItemStats(link) or {}) do
    if type(amount) == "number" then
      stats[statKey] = amount
    end
  end
  return {
    link = link,
    name = name,
    quality = quality,
    itemLevel = itemLevel,
    requiredLevel = requiredLevel,
    itemType = itemType,
    itemSubType = itemSubType,
    equipLocation = equipLocation,
    stats = stats
  }
end

local function equipmentDetails()
  local previous = current.equipmentDetails or {}
  local details = {}
  local found = 0
  for slot, slotName in ipairs(SLOT_NAMES) do
    local link = GetInventoryItemLink("player", slot)
    if link then
      local read = itemDetails(link)
      if read == nil and previous[slotName] and previous[slotName].link == link then
        read = previous[slotName]
      end
      if read then
        details[slotName] = read
        found = found + 1
      end
    end
  end
  if found == 0 then
    return nil
  end
  return details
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

local function columnPoints(configId)
  local info = C_Traits.GetConfigInfo(configId)
  local points = { 0, 0, 0 }
  for _, nodeId in ipairs(C_Traits.GetTreeNodes(info.treeIDs[1])) do
    local node = C_Traits.GetNodeInfo(configId, nodeId)
    if node and node.posX and (node.ranksPurchased or 0) > 0 then
      local column = columnOf(node.posX)
      points[column] = points[column] + node.ranksPurchased
    end
  end
  return points
end

local function savedTalentHit(group)
  local saved = current.talents
  if type(saved) ~= "table" or type(saved.groups) ~= "table" or type(saved.groups[group]) ~= "table" then
    return nil
  end
  return saved.groups[group].hit
end

local function talentHit()
  return { melee = GetHitModifier(), spell = GetSpellHitModifier() }
end

local function talents()
  local activeGroup = C_SpecializationInfo.GetActiveSpecGroup()
  local groups = {}
  for group = 1, GetNumSpecGroups() do
    local configId = C_SpecializationInfo.GetCombatConfigIDForSpecGroup(group)
    if configId then
      local hit = savedTalentHit(group)
      if group == activeGroup then
        hit = talentHit()
      end
      groups[group] = { points = columnPoints(configId), hit = hit }
    end
  end
  if next(groups) == nil then
    return nil
  end
  return { activeGroup = activeGroup, groups = groups }
end

local function chosenEntryId(node)
  if node.activeEntry and node.activeEntry.entryID then
    return node.activeEntry.entryID
  end
  if node.entryIDs then
    return node.entryIDs[1]
  end
  return nil
end

local function perkName(configId, node)
  local entryId = chosenEntryId(node)
  if not entryId then
    return false
  end
  local entry = C_Traits.GetEntryInfo(configId, entryId)
  if not entry or not entry.definitionID then
    return false
  end
  local definition = C_Traits.GetDefinitionInfo(entry.definitionID)
  if not definition or not definition.spellID then
    return false
  end
  return C_Spell.GetSpellName(definition.spellID) or false
end

local function legacyPerks()
  local configId = C_Traits.GetConfigIDByTreeID(LEGACY_TREE_ID)
  if not configId then
    return nil
  end
  local perks = {}
  for _, treeId in ipairs(C_Traits.GetConfigInfo(configId).treeIDs) do
    for _, nodeId in ipairs(C_Traits.GetTreeNodes(treeId)) do
      local node = C_Traits.GetNodeInfo(configId, nodeId)
      if node and (node.ranksPurchased or 0) > 0 then
        perks[nodeId] = { name = perkName(configId, node), rank = node.ranksPurchased, maxRank = node.maxRanks }
      end
    end
  end
  local points = C_Traits.GetTreeCurrencyInfo(configId, LEGACY_TREE_ID, false)[1]
  return { perks = perks, pointsSpent = points.spent, pointsEarned = points.maxQuantity }
end

local function knownProfession(name)
  for _, profession in ipairs(current.professions or {}) do
    if profession.name == name then
      return profession
    end
  end
  return nil
end

local function professionIndices(...)
  local indices = {}
  for position = 1, select("#", ...) do
    local index = select(position, ...)
    if index then
      indices[#indices + 1] = index
    end
  end
  return indices
end

local function knownFromSpellList(skillLineId)
  local list = UpgradinatorRecipeSpells and UpgradinatorRecipeSpells[skillLineId]
  if type(list) ~= "table" then
    return nil
  end
  local recipeIds = {}
  for position = 1, #list - 1, 2 do
    if C_SpellBook.IsSpellKnown(list[position]) == true then
      recipeIds[#recipeIds + 1] = list[position + 1]
    end
  end
  return recipeIds
end

local function addMissing(merged, seen, recipeIds)
  for _, recipeId in ipairs(recipeIds) do
    if not seen[recipeId] then
      seen[recipeId] = true
      merged[#merged + 1] = recipeId
    end
  end
end

local function withKnownRecipes(savedIds, skillLineId)
  local succeeded, knownIds = pcall(knownFromSpellList, skillLineId)
  if not succeeded or knownIds == nil or #knownIds == 0 then
    return savedIds
  end
  local merged = {}
  local seen = {}
  addMissing(merged, seen, savedIds or {})
  addMissing(merged, seen, knownIds)
  return merged
end

local function recipesOf(savedIds, skillLineId, scansRecipes)
  if scansRecipes or savedIds == nil then
    return withKnownRecipes(savedIds, skillLineId)
  end
  return savedIds
end

local function readProfessions(scansRecipes)
  local indices = professionIndices(GetProfessions())
  if #indices == 0 then
    return nil
  end
  local list = {}
  for _, index in ipairs(indices) do
    local name, _, skillLevel, maxSkillLevel, _, _, skillLineId = GetProfessionInfo(index)
    local previous = knownProfession(name) or {}
    list[#list + 1] = {
      name = name,
      skillLineId = skillLineId,
      skillPoints = skillLevel,
      maxSkillPoints = maxSkillLevel,
      recipeIds = recipesOf(previous.recipeIds, skillLineId, scansRecipes),
      recipesSeenAt = previous.recipesSeenAt
    }
  end
  return list
end

local function professions()
  return readProfessions(true)
end

local function professionsKeepingRecipes()
  return readProfessions(false)
end

local function isOwnTradeSkill()
  if C_TradeSkillUI.IsTradeSkillLinked and C_TradeSkillUI.IsTradeSkillLinked() then
    return false
  end
  if C_TradeSkillUI.IsTradeSkillGuild and C_TradeSkillUI.IsTradeSkillGuild() then
    return false
  end
  if C_TradeSkillUI.IsNPCCrafting and C_TradeSkillUI.IsNPCCrafting() then
    return false
  end
  return true
end

local function learnedRecipeIds()
  local recipeIds = {}
  for _, recipeId in ipairs(C_TradeSkillUI.GetAllRecipeIDs()) do
    local recipe = C_TradeSkillUI.GetRecipeInfo(recipeId)
    if recipe and recipe.learned and recipe.skillLineAbilityID then
      recipeIds[#recipeIds + 1] = recipe.skillLineAbilityID
    end
  end
  return recipeIds
end

local function recordOpenProfession()
  if not isOwnTradeSkill() then
    return nil
  end
  local open = C_TradeSkillUI.GetBaseProfessionInfo()
  if not open or not open.professionName or open.professionName == "" then
    return nil
  end
  local recipeIds = learnedRecipeIds()
  if #recipeIds == 0 then
    return nil
  end
  local profession = knownProfession(open.professionName)
  if not profession then
    current.professions = current.professions or {}
    profession = { name = open.professionName }
    current.professions[#current.professions + 1] = profession
  end
  if type(open.professionID) == "number" then
    profession.skillLineId = open.professionID
  end
  profession.skillPoints = open.skillLevel
  profession.maxSkillPoints = open.maxSkillLevel
  profession.recipeIds = recipeIds
  profession.recipesSeenAt = time()
  current.savedAt = time()
  return open.professionName
end

local function lastBagIndex()
  return NUM_TOTAL_EQUIPPED_BAG_SLOTS or NUM_BAG_SLOTS or 4
end

local function containerSlots(bag)
  if C_Container and C_Container.GetContainerNumSlots then
    return C_Container.GetContainerNumSlots(bag) or 0
  end
  return GetContainerNumSlots(bag) or 0
end

local function slotItem(bag, slot)
  if C_Container and C_Container.GetContainerItemInfo then
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info then
      return info.itemID, info.stackCount
    end
    return nil, nil
  end
  local _, count, _, _, _, _, _, _, _, itemId = GetContainerItemInfo(bag, slot)
  return itemId, count
end

local function addContainer(counts, bag)
  local slots = containerSlots(bag)
  for slot = 1, slots do
    local itemId, count = slotItem(bag, slot)
    if itemId then
      counts[itemId] = (counts[itemId] or 0) + (count or 1)
    end
  end
  return slots
end

local function isGear(itemId)
  if not (C_Item and C_Item.GetItemInfoInstant) then
    return false
  end
  local _, _, _, equipLocation = C_Item.GetItemInfoInstant(itemId)
  return type(equipLocation) == "string" and not NOT_GEAR[equipLocation]
end

local function addLink(links, itemId, link)
  local list = links[itemId] or {}
  for _, known in ipairs(list) do
    if known == link then
      return
    end
  end
  list[#list + 1] = link
  links[itemId] = list
end

local function anyCopy()
  return true
end

local function unboundCopy(info)
  return info.isBound == false
end

local function addMatchingLinks(links, bag, matches)
  local slots = containerSlots(bag)
  if not (C_Container and C_Container.GetContainerItemInfo) then
    return slots
  end
  for slot = 1, slots do
    local info = C_Container.GetContainerItemInfo(bag, slot)
    if info and info.itemID and info.hyperlink and matches(info) and isGear(info.itemID) then
      addLink(links, info.itemID, info.hyperlink)
    end
  end
  return slots
end

local function addContainerLinks(links, bag)
  return addMatchingLinks(links, bag, anyCopy)
end

local function addUnboundLinks(links, bag)
  return addMatchingLinks(links, bag, unboundCopy)
end

local function bagIndices()
  local indices = {}
  for bag = 0, lastBagIndex() do
    indices[#indices + 1] = bag
  end
  return indices
end

local function bankIndices()
  local indices = { BANK_CONTAINER or -1 }
  local firstBankBag = lastBagIndex() + 1
  for bag = firstBankBag, firstBankBag + (NUM_BANKBAGSLOTS or 6) - 1 do
    indices[#indices + 1] = bag
  end
  return indices
end

local function readContainers(indices, addFrom)
  local found = {}
  local slots = 0
  for _, bag in ipairs(indices) do
    slots = slots + addFrom(found, bag)
  end
  if slots == 0 then
    return nil
  end
  return found
end

local function bags()
  return readContainers(bagIndices(), addContainer)
end

local function bagLinks()
  return readContainers(bagIndices(), addContainerLinks)
end

local function bagUnboundLinks()
  return readContainers(bagIndices(), addUnboundLinks)
end

local function bank()
  if not bankOpen then
    return nil
  end
  return readContainers(bankIndices(), addContainer)
end

local function bankLinks()
  if not bankOpen then
    return nil
  end
  return readContainers(bankIndices(), addContainerLinks)
end

local function bankUnboundLinks()
  if not bankOpen then
    return nil
  end
  return readContainers(bankIndices(), addUnboundLinks)
end

local function weaponSpells()
  local known = {}
  for _, spellId in ipairs(WEAPON_SPELL_IDS) do
    if C_SpellBook.IsSpellKnown(spellId) == true then
      known[#known + 1] = spellId
    end
  end
  if #known == 0 then
    return nil
  end
  return known
end

local function mail()
  if not mailOpen then
    return nil
  end
  local counts = {}
  for index = 1, GetInboxNumItems() do
    for attachment = 1, ATTACHMENTS_MAX_RECEIVE or 16 do
      local _, itemId, _, count = GetInboxItem(index, attachment)
      if itemId then
        counts[itemId] = (counts[itemId] or 0) + (count or 1)
      end
    end
  end
  return counts
end

local function mailLinks()
  if not mailOpen then
    return nil
  end
  local links = {}
  for index = 1, GetInboxNumItems() do
    for attachment = 1, ATTACHMENTS_MAX_RECEIVE or 16 do
      local _, itemId = GetInboxItem(index, attachment)
      local link = itemId and GetInboxItemLink and GetInboxItemLink(index, attachment)
      if link and isGear(itemId) then
        addLink(links, itemId, link)
      end
    end
  end
  return links
end

local function mailReadTime()
  if not mailOpen then
    return nil
  end
  return time()
end

local function sentItems()
  local items = {}
  local found = false
  for slot = 1, ATTACHMENTS_MAX_SEND or 12 do
    local name, itemId, _, count = GetSendMailItem(slot)
    if name and itemId then
      items[itemId] = (items[itemId] or 0) + (count or 1)
      found = true
    end
  end
  if found then
    return items
  end
  return nil
end

local function rememberSend(recipient)
  pendingSend = nil
  local items = sentItems()
  if type(recipient) == "string" and recipient ~= "" and items then
    pendingSend = { to = recipient, items = items }
  end
end

local function onSendMail(recipient)
  pcall(rememberSend, recipient)
end

local function recentSentMail(now)
  local kept = {}
  for _, sent in ipairs(current.sentMail or {}) do
    if now - (sent.at or 0) < SENT_MAIL_KEEP_SECONDS then
      kept[#kept + 1] = sent
    end
  end
  return kept
end

local function keepSentMail()
  if pendingSend == nil then
    return
  end
  local now = time()
  local sentMail = recentSentMail(now)
  sentMail[#sentMail + 1] = { to = pendingSend.to, at = now, items = pendingSend.items }
  current.sentMail = sentMail
  current.savedAt = now
  pendingSend = nil
end

local function reputations()
  local merged = current.reputations or {}
  local seen = 0
  for index = 1, C_Reputation.GetNumFactions() do
    local faction = C_Reputation.GetFactionDataByIndex(index)
    if faction and faction.factionID and faction.factionID > 0 and (not faction.isHeader or faction.isHeaderWithRep) then
      merged[faction.factionID] = { reaction = faction.reaction, standing = faction.currentStanding }
      seen = seen + 1
    end
  end
  if seen == 0 then
    return nil
  end
  return merged
end

local function completedQuests()
  local questIds = C_QuestLog.GetAllCompletedQuestIDs()
  if not questIds or #questIds == 0 then
    return nil
  end
  return questIds
end

local function isQuestComplete(questId)
  if C_QuestLog.IsComplete then
    return C_QuestLog.IsComplete(questId) == true
  end
  return false
end

local function questLog()
  local quests = {}
  for index = 1, C_QuestLog.GetNumQuestLogEntries() do
    local info = C_QuestLog.GetInfo(index)
    if info and not info.isHeader and info.questID and info.questID > 0 then
      quests[#quests + 1] = { questId = info.questID, complete = isQuestComplete(info.questID) }
    end
  end
  return quests
end

local function rememberTurnIn(questId)
  if not questId then
    return
  end
  current.completedQuestIds = current.completedQuestIds or {}
  for _, knownId in ipairs(current.completedQuestIds) do
    if knownId == questId then
      return
    end
  end
  current.completedQuestIds[#current.completedQuestIds + 1] = questId
  current.savedAt = time()
end

local function rememberLevel(newLevel)
  if newLevel and newLevel > 0 then
    current.level = newLevel
    current.savedAt = time()
  end
end

local function refreshAll()
  update("character", identity)
  update("level", level)
  update("gameRules", gameRules)
  update("money", money)
  update("equipment", equipment)
  update("equipmentIcons", equipmentIcons)
  update("equipmentDetails", equipmentDetails)
  update("bags", bags)
  update("bagLinks", bagLinks)
  update("bagUnboundLinks", bagUnboundLinks)
  update("weaponSpells", weaponSpells)
  update("talents", talents)
  update("legacy", legacyPerks)
  update("professions", professions)
  update("reputations", reputations)
  update("completedQuestIds", completedQuests)
  update("questLog", questLog)
end

local function runQuestLogUpdate()
  questLogScheduled = false
  update("questLog", questLog)
end

local function scheduleQuestLogUpdate()
  if questLogScheduled then
    return
  end
  questLogScheduled = true
  C_Timer.After(CHANGE_DELAY_SECONDS, runQuestLogUpdate)
end

local function runEquipmentDetailsUpdate()
  equipmentDetailsScheduled = false
  update("equipmentDetails", equipmentDetails)
end

local function scheduleEquipmentDetailsUpdate()
  if equipmentDetailsScheduled then
    return
  end
  equipmentDetailsScheduled = true
  C_Timer.After(CHANGE_DELAY_SECONDS, runEquipmentDetailsUpdate)
end

local function runReputationsUpdate()
  reputationsScheduled = false
  update("reputations", reputations)
end

local function scheduleReputationsUpdate()
  if reputationsScheduled then
    return
  end
  reputationsScheduled = true
  C_Timer.After(CHANGE_DELAY_SECONDS, runReputationsUpdate)
end

local function updateBags()
  update("bags", bags)
  update("bagLinks", bagLinks)
  update("bagUnboundLinks", bagUnboundLinks)
end

local function updateBank()
  update("bank", bank)
  update("bankLinks", bankLinks)
  update("bankUnboundLinks", bankUnboundLinks)
end

local function updateTalents()
  update("talents", talents)
  update("legacy", legacyPerks)
end

local function readAfterLastChange(name, delaySeconds, read)
  local thisRead = (latestReads[name] or 0) + 1
  latestReads[name] = thisRead
  local function readIfLatest()
    if latestReads[name] == thisRead then
      read()
    end
  end
  C_Timer.After(delaySeconds, readIfLatest)
end

local function updateProfessions()
  update("professions", professions)
end

local function scheduleTalentsUpdate()
  readAfterLastChange("talents", TALENT_DELAY_SECONDS, updateTalents)
end

local function scheduleProfessionsUpdate()
  readAfterLastChange("professions", CHANGE_DELAY_SECONDS, updateProfessions)
end

local function displayName()
  local firstName, surname = UnitName("player")
  if surname and surname ~= "" then
    return firstName .. " " .. surname
  end
  return firstName
end

local function runScheduledRefresh()
  refreshScheduled = false
  refreshAll()
  if isNewCharacter then
    isNewCharacter = false
    print(string.format(FIRST_SAVE_MESSAGE, displayName()))
  end
end

local function scheduleRefresh()
  if refreshScheduled then
    return
  end
  refreshScheduled = true
  C_Timer.After(REFRESH_DELAY_SECONDS, runScheduledRefresh)
end

local function onEvent(_, event, ...)
  if event == "PLAYER_LOGIN" then
    attachToSavedVariables()
    update("character", identity)
    update("completedQuestIds", completedQuests)
  elseif current == nil then
    return
  elseif event == "PLAYER_ENTERING_WORLD" then
    scheduleRefresh()
  elseif event == "PLAYER_EQUIPMENT_CHANGED" then
    update("equipment", equipment)
    update("equipmentIcons", equipmentIcons)
    scheduleEquipmentDetailsUpdate()
  elseif event == "PLAYER_MONEY" then
    update("money", money)
  elseif event == "PLAYER_LEVEL_UP" then
    rememberLevel(...)
  elseif event == "TRAIT_CONFIG_UPDATED" then
    updateTalents()
    scheduleTalentsUpdate()
  elseif event == "ACTIVE_TALENT_GROUP_CHANGED" or event == "ACTIVE_COMBAT_CONFIG_CHANGED" then
    scheduleTalentsUpdate()
  elseif event == "SKILL_LINES_CHANGED" then
    update("professions", professionsKeepingRecipes)
  elseif event == "NEW_RECIPE_LEARNED" then
    updateProfessions()
    scheduleProfessionsUpdate()
  elseif event == "TRADE_SKILL_LIST_UPDATE" then
    pcall(recordOpenProfession)
  elseif event == "BAG_UPDATE_DELAYED" then
    updateBags()
    updateBank()
  elseif event == "BANKFRAME_OPENED" then
    bankOpen = true
    updateBank()
  elseif event == "PLAYERBANKSLOTS_CHANGED" then
    updateBank()
  elseif event == "BANKFRAME_CLOSED" then
    bankOpen = false
  elseif event == "MAIL_SHOW" then
    mailOpen = true
  elseif event == "MAIL_INBOX_UPDATE" then
    update("mail", mail)
    update("mailLinks", mailLinks)
    update("mailReadAt", mailReadTime)
  elseif event == "MAIL_CLOSED" then
    mailOpen = false
  elseif event == "MAIL_SEND_SUCCESS" then
    pcall(keepSentMail)
  elseif event == "MAIL_FAILED" then
    pendingSend = nil
  elseif event == "QUEST_LOG_UPDATE" then
    scheduleQuestLogUpdate()
  elseif event == "UPDATE_FACTION" then
    scheduleReputationsUpdate()
  elseif event == "QUEST_TURNED_IN" then
    rememberTurnIn(...)
  end
end

local function listenTo(event)
  local succeeded, problem = pcall(frame.RegisterEvent, frame, event)
  if not succeeded then
    rejectedEvents[event] = tostring(problem)
  end
end

frame:SetScript("OnEvent", onEvent)
for _, event in ipairs(LISTENED_EVENTS) do
  listenTo(event)
end
if type(SendMail) == "function" then
  hooksecurefunc("SendMail", onSendMail)
end
