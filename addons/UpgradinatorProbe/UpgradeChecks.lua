local tools = UpgradinatorProbeTools
local called = tools.called
local flat = tools.flat
local isSecret = tools.isSecret
local plain = tools.plain
local resolved = tools.resolved
local safely = tools.safely
local CHAT_PREFIX = tools.CHAT_PREFIX
local WORN_SLOT_FIRST = 1
local WORN_SLOT_LAST = 19
local SHIRT_SLOT = 4
local TABARD_SLOT = 19
local KEPT_ENTRIES_LIMIT = 20
local MENU_LABEL = "Add to Upgradinator (test)"
local MENU_TAGS = { "MENU_UNIT_PLAYER", "MENU_UNIT_PARTY", "MENU_UNIT_RAID_PLAYER", "MENU_UNIT_FRIEND", "MENU_UNIT_TARGET", "MENU_UNIT_ENEMY_PLAYER" }
local MENU_DELAY_SECONDS = 1
local INSPECT_TIMEOUT_SECONDS = 5
local INSPECT_READ_DELAYS = { 0, 1, 3 }
local INSPECT_DISTANCE = 1
local FOLLOW_DISTANCE = 4
local READY_RETRY_SECONDS = 0.1
local READY_RETRIES_LIMIT = 100
local BROWSE_TIMEOUT_SECONDS = 20
local SEARCH_TIMEOUT_SECONDS = 4
local STATS_DELAY_SECONDS = 1
local LOAD_ITEMS_LIMIT = 300
local LOAD_READ_DELAYS = { 1, 3, 5 }
local SUFFIX_SAMPLES = 8
local PLAIN_SAMPLES = 4
local TOOLTIP_LINES_LIMIT = 30
local WEAPON_CLASS = 2
local ARMOR_CLASS = 4
local MISCELLANEOUS = 0
local CLOTH = 1
local MAIL = 3
local PLATE = 4
local SHIELDS = 6
local CLOAK_INVENTORY_TYPE = 16
local WEAPON_SUBCLASSES = { 0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 13, 15, 16, 18, 19 }
local QUALITY_FILTERS = { "UncommonQuality", "RareQuality", "EpicQuality" }
local BROWSES = {
  { name = "mail 10 to 20", armor = MAIL, minLevel = 10, maxLevel = 20 },
  { name = "cloth 30 to 40", armor = CLOTH, minLevel = 30, maxLevel = 40 },
  { name = "plate 50 to 60", armor = PLATE, minLevel = 50, maxLevel = 60 }
}

local frame = CreateFrame("Frame")
local pendingInspect = nil
local auctionHouseIsOpen = false
local run = nil

local function say(text)
  print(CHAT_PREFIX .. text)
end

local function checks()
  UpgradinatorProbeDB.upgradeChecks = UpgradinatorProbeDB.upgradeChecks or {}
  return UpgradinatorProbeDB.upgradeChecks
end

local function keep(name, entry)
  local saved = checks()
  saved[name] = saved[name] or {}
  if #saved[name] >= KEPT_ENTRIES_LIMIT then
    table.remove(saved[name], 1)
  end
  saved[name][#saved[name] + 1] = entry
end

local function noteProblem(where, problem)
  keep("problems", { where = where, problem = tostring(problem), at = time() })
  say("something went wrong (" .. where .. "). It's noted in the save.")
end

local function guarded(where, action, ...)
  local succeeded, problem = pcall(action, ...)
  if not succeeded then
    noteProblem(where, problem)
  end
end

local function later(seconds, where, action, first, second, third, fourth)
  local function act()
    guarded(where, action, first, second, third, fourth)
  end
  C_Timer.After(seconds, act)
end

local function answer(path, ...)
  local target = resolved(path)
  if type(target) ~= "function" then
    return nil
  end
  local succeeded, value = pcall(target, ...)
  if succeeded then
    return value
  end
  return nil
end

local function isRefused(value)
  return not isSecret(value) and not value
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

local function unitFacts(unit)
  return {
    unit = plain(unit),
    name = called("UnitName", unit),
    guid = called("UnitGUID", unit),
    class = called("UnitClass", unit),
    race = called("UnitRace", unit),
    level = called("UnitLevel", unit),
    faction = called("UnitFactionGroup", unit),
    isPlayer = called("UnitIsPlayer", unit),
    inParty = called("UnitInParty", unit),
    canInspect = called("CanInspect", unit),
    inInspectDistance = called("CheckInteractDistance", unit, INSPECT_DISTANCE),
    inFollowDistance = called("CheckInteractDistance", unit, FOLLOW_DISTANCE),
    inCombat = called("InCombatLockdown")
  }
end

local function inspectedItem(unit, slot)
  local link = GetInventoryItemLink(unit, slot)
  if isSecret(link) then
    return { link = "secret" }
  end
  if not link then
    return false
  end
  return { link = link, stats = safely(tools.modernItemStats, link) }
end

local function inspectedGear(unit)
  local gear = {}
  for slot = WORN_SLOT_FIRST, WORN_SLOT_LAST do
    gear[slot] = safely(inspectedItem, unit, slot)
  end
  return gear
end

local function inspectedTalents()
  local configId = resolved("Constants.TraitConsts.INSPECT_TRAIT_CONFIG_ID")
  if type(configId) ~= "number" then
    return { configId = "missing" }
  end
  local info = C_Traits.GetConfigInfo(configId)
  if type(info) ~= "table" or type(info.treeIDs) ~= "table" or not info.treeIDs[1] then
    return { configId = configId, config = flat(info) or false }
  end
  local columns = tools.talentColumns(tools.traitTree(info.treeIDs[1], configId))
  return { configId = configId, treeId = columns.treeId, points = columns.points, picked = columns.picked }
end

local function inspectReading(unit, delay)
  return {
    delay = delay,
    guid = called("UnitGUID", unit),
    gear = safely(inspectedGear, unit),
    talents = safely(inspectedTalents),
    hasInspectData = called("C_Traits.HasValidInspectData"),
    talentText = called("C_Traits.GenerateInspectImportString", unit),
    specialization = called("C_SpecializationInfo.GetInspectSpecialization", unit),
    globalSpecialization = called("GetInspectSpecialization", unit),
    itemLevel = called("C_PaperDollInfo.GetInspectItemLevel", unit)
  }
end

local function gearCount(gear)
  local count = 0
  for slot = WORN_SLOT_FIRST, WORN_SLOT_LAST do
    if slot ~= SHIRT_SLOT and slot ~= TABARD_SLOT and type(gear[slot]) == "table" and gear[slot].link then
      count = count + 1
    end
  end
  return count
end

local function talentText(talents)
  if type(talents.points) ~= "table" then
    return "talents not readable"
  end
  return "talents " .. table.concat(talents.points, "/")
end

local function readInspected(current, delay)
  local reading = inspectReading(current.unit, delay)
  current.entry.reads[#current.entry.reads + 1] = reading
  if delay == INSPECT_READ_DELAYS[#INSPECT_READ_DELAYS] then
    say("read " .. gearCount(reading.gear) .. " worn items, " .. talentText(reading.talents) .. ".")
  end
end

local function isPendingPlayer(guid)
  if isSecret(guid) or isSecret(pendingInspect.guid) then
    return true
  end
  return guid == pendingInspect.guid
end

local function onInspectReady(guid)
  if pendingInspect == nil or not isPendingPlayer(guid) then
    return
  end
  local current = pendingInspect
  pendingInspect = nil
  current.entry.readyAfter = GetTime() - current.requestedAt
  for _, delay in ipairs(INSPECT_READ_DELAYS) do
    later(delay, "reading the inspected player", readInspected, current, delay)
  end
end

local function giveUpOnInspect(current)
  if pendingInspect == current then
    pendingInspect = nil
    current.entry.timedOut = true
    say("the game gave no answer. Stand closer and try again.")
  end
end

local function startInspect(unit, source)
  local entry = { source = source, at = time(), facts = unitFacts(unit), reads = {} }
  keep("inspects", entry)
  if isRefused(answer("UnitIsPlayer", unit)) then
    say("that's not a player.")
    return
  end
  if isRefused(answer("CanInspect", unit)) then
    say("the game won't let you inspect this player from here. Stand closer and try again.")
    return
  end
  local current = { unit = unit, guid = UnitGUID(unit), entry = entry, requestedAt = GetTime() }
  pendingInspect = current
  later(INSPECT_TIMEOUT_SECONDS, "waiting for the inspected player", giveUpOnInspect, current)
  NotifyInspect(unit)
  say("asked the game for this player's gear. Stay close for 4 seconds.")
end

local function unitOfMenu(contextData)
  if type(contextData) ~= "table" then
    return nil
  end
  return contextData.unit
end

local function inspectFromMenu(tag, contextData)
  local unit = unitOfMenu(contextData)
  if unit == nil then
    keep("menuClicksWithoutUnit", { tag = tag, context = flat(contextData) })
    say("this menu doesn't say where the player is. Right-click the character or their portrait instead.")
    return
  end
  startInspect(unit, tag)
end

local function addMenuEntry(tag)
  local function onClick(contextData)
    guarded("the right-click menu", inspectFromMenu, tag, contextData)
  end
  local function addTo(_, rootDescription, contextData)
    keep("menusOpened", { tag = tag, context = flat(contextData) })
    local function clicked()
      onClick(contextData)
    end
    rootDescription:CreateButton(MENU_LABEL, clicked)
  end
  local function addSafely(owner, rootDescription, contextData)
    guarded("opening the right-click menu", addTo, owner, rootDescription, contextData)
  end
  return called("Menu.ModifyMenu", tag, addSafely)
end

local function registerMenus()
  local registered = {}
  for _, tag in ipairs(MENU_TAGS) do
    registered[tag] = addMenuEntry(tag)
  end
  checks().menusRegistered = registered
end

local function classFiltersFor(browse)
  local filters = {
    { classID = ARMOR_CLASS, subClassID = browse.armor },
    { classID = ARMOR_CLASS, subClassID = MISCELLANEOUS }
  }
  if browse.armor ~= CLOTH then
    filters[#filters + 1] = { classID = ARMOR_CLASS, subClassID = CLOTH, inventoryType = CLOAK_INVENTORY_TYPE }
    filters[#filters + 1] = { classID = ARMOR_CLASS, subClassID = SHIELDS }
  end
  for _, subClass in ipairs(WEAPON_SUBCLASSES) do
    filters[#filters + 1] = { classID = WEAPON_CLASS, subClassID = subClass }
  end
  return filters
end

local function qualityFilters()
  local filters = {}
  for _, name in ipairs(QUALITY_FILTERS) do
    local value = resolved("Enum.AuctionHouseFilter." .. name)
    if value ~= nil then
      filters[#filters + 1] = value
    end
  end
  return filters
end

local function queryFor(browse)
  return {
    searchString = "",
    sorts = {},
    minLevel = browse.minLevel,
    maxLevel = browse.maxLevel,
    filters = qualityFilters(),
    itemClassFilters = classFiltersFor(browse)
  }
end

local function searchSorts()
  local buyout = resolved("Enum.AuctionHouseSortOrder.Buyout")
  if buyout == nil then
    return {}
  end
  return { { sortOrder = buyout, reverseSort = false } }
end

local function stopRun(reason)
  if run then
    run.entry.stopped = reason
    run = nil
    say("stopped: " .. reason .. ".")
  end
end

local function whenReady(current, where, action, retries)
  if run ~= current then
    return
  end
  if answer("C_AuctionHouse.IsThrottledMessageSystemReady") ~= false then
    action(current)
    return
  end
  current.entry.waits = current.entry.waits + 1
  if retries >= READY_RETRIES_LIMIT then
    stopRun("the auction house stayed busy")
    return
  end
  later(READY_RETRY_SECONDS, where, whenReady, current, where, action, retries + 1)
end

local function kindOf(itemId)
  local _, _, _, equipSlot, _, classId, subClassId = C_Item.GetItemInfoInstant(itemId)
  return tostring(equipSlot) .. " " .. tostring(classId) .. "/" .. tostring(subClassId)
end

local function describeRows(rows)
  local summary = { rows = #rows, withSuffix = 0, kinds = {}, first = {} }
  for index, row in ipairs(rows) do
    if (row.itemKey.itemSuffix or 0) ~= 0 then
      summary.withSuffix = summary.withSuffix + 1
    end
    local kind = safely(kindOf, row.itemKey.itemID)
    if type(kind) == "string" then
      summary.kinds[kind] = (summary.kinds[kind] or 0) + 1
    end
    if index <= 3 then
      summary.first[index] = { row = flat(row), key = flat(row.itemKey) }
    end
  end
  return summary
end

local function itemLink(itemId)
  return "item:" .. itemId
end

local function hasStats(itemId)
  local stats = C_Item.GetItemStats(itemLink(itemId))
  return type(stats) == "table" and next(stats) ~= nil
end

local function loadedCount(itemIds)
  local loaded = { cached = 0, withStats = 0 }
  local startedAt = debugprofilestop()
  for _, itemId in ipairs(itemIds) do
    if hasStats(itemId) then
      loaded.withStats = loaded.withStats + 1
    end
  end
  loaded.milliseconds = debugprofilestop() - startedAt
  for _, itemId in ipairs(itemIds) do
    if C_Item.IsItemDataCachedByID(itemId) then
      loaded.cached = loaded.cached + 1
    end
  end
  return loaded
end

local function differentItems(rows)
  local seen = {}
  local itemIds = {}
  for _, row in ipairs(rows) do
    local itemId = row.itemKey.itemID
    if not seen[itemId] and #itemIds < LOAD_ITEMS_LIMIT then
      seen[itemId] = true
      itemIds[#itemIds + 1] = itemId
    end
  end
  return itemIds
end

local function sampleRows(rows)
  local samples = {}
  local seen = {}
  local left = { suffix = SUFFIX_SAMPLES, plain = PLAIN_SAMPLES }
  for _, row in ipairs(rows) do
    local suffix = row.itemKey.itemSuffix or 0
    local group = "plain"
    local identity = "item " .. row.itemKey.itemID
    if suffix ~= 0 then
      group = "suffix"
      identity = "suffix " .. suffix
    end
    if left[group] > 0 and not seen[identity] then
      seen[identity] = true
      left[group] = left[group] - 1
      samples[#samples + 1] = row
    end
  end
  return samples
end

local function keyTooltip(itemKey)
  if type(resolved("C_TooltipInfo.GetItemKey")) ~= "function" then
    return "missing"
  end
  return linesOf(C_TooltipInfo.GetItemKey(itemKey.itemID, itemKey.itemLevel or 0, itemKey.itemSuffix or 0))
end

local function keyReading(itemKey)
  return {
    info = called("C_AuctionHouse.GetItemKeyInfo", itemKey),
    tooltip = safely(keyTooltip, itemKey),
    baseStats = safely(tools.modernItemStats, itemLink(itemKey.itemID))
  }
end

local function finishRun(current)
  if run ~= current then
    return
  end
  for index, row in ipairs(current.samples) do
    current.entry.samples[index].later = keyReading(row.itemKey)
  end
  current.entry.finished = true
  run = nil
  local seconds = {}
  for index, browse in ipairs(current.entry.browses) do
    seconds[index] = string.format("%.1f", browse.seconds or 0)
  end
  say("done. The searches took " .. table.concat(seconds, ", ") .. " seconds. Now /reload to save it.")
end

local sampleNext

local function finishSample(current, sample)
  if run ~= current or current.sample ~= sample then
    return
  end
  if sample.link then
    sample.entry.statsLater = safely(tools.modernItemStats, sample.link)
  else
    sample.entry.timedOut = true
  end
  current.sample = nil
  whenReady(current, "the next item", sampleNext, 0)
end

local function sendSampleSearch(current)
  local row = current.samples[#current.entry.samples + 1]
  local entry = { key = flat(row.itemKey), minPrice = row.minPrice or false, atOnce = keyReading(row.itemKey) }
  current.entry.samples[#current.entry.samples + 1] = entry
  local sample = { itemKey = row.itemKey, entry = entry }
  current.sample = sample
  later(SEARCH_TIMEOUT_SECONDS, "waiting for an item's listings", finishSample, current, sample)
  C_AuctionHouse.SendSearchQuery(row.itemKey, searchSorts(), true)
end

function sampleNext(current)
  if #current.entry.samples >= #current.samples then
    finishRun(current)
    return
  end
  sendSampleSearch(current)
end

local function isSameKey(first, second)
  return first.itemID == second.itemID and (first.itemSuffix or 0) == (second.itemSuffix or 0)
end

local function onItemResults(itemKey)
  local sample = run and run.sample
  if not sample or sample.link or type(itemKey) ~= "table" or not isSameKey(itemKey, sample.itemKey) then
    return
  end
  local info = C_AuctionHouse.GetItemSearchResultInfo(sample.itemKey, 1)
  if type(info) ~= "table" or not info.itemLink then
    return
  end
  sample.link = info.itemLink
  sample.entry.listing = flat(info)
  sample.entry.listings = called("C_AuctionHouse.GetNumItemSearchResults", sample.itemKey)
  sample.entry.stats = safely(tools.modernItemStats, info.itemLink)
  later(STATS_DELAY_SECONDS, "an item's stats", finishSample, run, sample)
end

local function startSampling(current)
  if run ~= current then
    return
  end
  say("reading " .. #current.samples .. " items, about " .. #current.samples * 2 .. " seconds.")
  whenReady(current, "the first item", sampleNext, 0)
end

local function readLoaded(current, delay)
  if run ~= current then
    return
  end
  current.entry.loading[#current.entry.loading + 1] = { delay = delay, loaded = loadedCount(current.itemIds) }
  if delay == LOAD_READ_DELAYS[#LOAD_READ_DELAYS] then
    startSampling(current)
  end
end

local function startLoading(current)
  current.samples = sampleRows(current.rows)
  current.itemIds = differentItems(current.rows)
  current.entry.itemsToLoad = #current.itemIds
  current.entry.loading = { { delay = 0, loaded = loadedCount(current.itemIds) } }
  for _, itemId in ipairs(current.itemIds) do
    C_Item.RequestLoadItemDataByID(itemId)
  end
  for _, delay in ipairs(LOAD_READ_DELAYS) do
    later(delay, "loading item data", readLoaded, current, delay)
  end
end

local browseNext

local function finishBrowse(current, browse)
  if run ~= current or current.browse ~= browse then
    return
  end
  current.browse = nil
  browse.entry.seconds = GetTime() - browse.sentAt
  browse.entry.isFull = called("C_AuctionHouse.HasFullBrowseResults")
  local rows = C_AuctionHouse.GetBrowseResults() or {}
  browse.entry.found = describeRows(rows)
  for _, row in ipairs(rows) do
    current.rows[#current.rows + 1] = row
  end
  whenReady(current, "the next search", browseNext, 0)
end

local function giveUpOnBrowse(current, browse)
  if run == current and current.browse == browse then
    browse.entry.timedOut = true
    finishBrowse(current, browse)
  end
end

local function askForMore(current)
  if current.browse then
    C_AuctionHouse.RequestMoreBrowseResults()
  end
end

local function onBrowseResults()
  local browse = run and run.browse
  if not browse then
    return
  end
  browse.entry.pages = browse.entry.pages + 1
  if C_AuctionHouse.HasFullBrowseResults() then
    finishBrowse(run, browse)
    return
  end
  whenReady(run, "the next page", askForMore, 0)
end

function browseNext(current)
  local wanted = BROWSES[#current.entry.browses + 1]
  if wanted == nil then
    startLoading(current)
    return
  end
  local entry = { name = wanted.name, pages = 0 }
  current.entry.browses[#current.entry.browses + 1] = entry
  local browse = { entry = entry, sentAt = GetTime() }
  current.browse = browse
  later(BROWSE_TIMEOUT_SECONDS, "waiting for a search", giveUpOnBrowse, current, browse)
  C_AuctionHouse.SendBrowseQuery(queryFor(wanted))
end

local function startAuctionCheck()
  if not auctionHouseIsOpen then
    say("open the auction house first.")
    return
  end
  if run then
    say("still busy with the last one.")
    return
  end
  local entry = { at = time(), browses = {}, samples = {}, waits = 0 }
  keep("auctionChecks", entry)
  run = { entry = entry, rows = {} }
  say("searching three times, then reading a few items. Keep the auction house open and don't search meanwhile.")
  whenReady(run, "the first search", browseNext, 0)
end

local function onCommand(text)
  local word = string.lower(string.match(text or "", "^%s*(.-)%s*$"))
  if word == "ah" then
    guarded("the auction house check", startAuctionCheck)
  elseif word == "inspect" then
    guarded("inspecting your target", startInspect, "target", "command")
  else
    say("/upprobe ah at the auction house, or /upprobe inspect with a player targeted.")
  end
end

local function onEvent(_, event, ...)
  if event == "PLAYER_LOGIN" then
    later(MENU_DELAY_SECONDS, "adding the right-click menu", registerMenus)
    say("right-click a player for \"" .. MENU_LABEL .. "\". At the auction house, type /upprobe ah.")
  elseif event == "INSPECT_READY" then
    onInspectReady(...)
  elseif event == "AUCTION_HOUSE_SHOW" then
    auctionHouseIsOpen = true
  elseif event == "AUCTION_HOUSE_CLOSED" then
    auctionHouseIsOpen = false
    stopRun("the auction house closed")
  elseif event == "ITEM_SEARCH_RESULTS_UPDATED" then
    onItemResults(...)
  elseif event == "ADDON_ACTION_BLOCKED" or event == "ADDON_ACTION_FORBIDDEN" then
    keep("blockedActions", { event = event, addon = plain((...)), action = plain((select(2, ...))) })
  else
    onBrowseResults()
  end
end

local function onEventSafely(self, event, ...)
  guarded(event, onEvent, self, event, ...)
end

local function listenTo(event)
  return pcall(frame.RegisterEvent, frame, event)
end

frame:SetScript("OnEvent", onEventSafely)
listenTo("PLAYER_LOGIN")
listenTo("INSPECT_READY")
listenTo("AUCTION_HOUSE_SHOW")
listenTo("AUCTION_HOUSE_CLOSED")
listenTo("AUCTION_HOUSE_BROWSE_RESULTS_UPDATED")
listenTo("AUCTION_HOUSE_BROWSE_RESULTS_ADDED")
listenTo("ITEM_SEARCH_RESULTS_UPDATED")
listenTo("ADDON_ACTION_BLOCKED")
listenTo("ADDON_ACTION_FORBIDDEN")

SLASH_UPGRADINATORPROBE1 = "/upprobe"
SlashCmdList.UPGRADINATORPROBE = onCommand
