local SCANNER_VERSION = "0.2.0"
local REMINDER_DELAY_SECONDS = 10
local CONCURRENT_REQUESTS = 20
local TICK_SECONDS = 0.1
local ANSWER_TIMEOUT_SECONDS = 15
local PROGRESS_STEPS = 10
local STANDING_LEVELS = 8
local CHAT_PREFIX = "|cff33ff99Upgradinator scanner:|r "
local NO_REQUIREMENT = "none"
local NO_ANSWER = "unanswered"

local frame = CreateFrame("Frame")
local scan = nil

local function say(text)
  print(CHAT_PREFIX .. text)
end

local function escapedPattern(text)
  return (string.gsub(text, "([%(%)%.%%%+%-%*%?%[%]%^%$])", "%%%1"))
end

local function requirementPattern()
  local template = ITEM_REQ_REPUTATION
  if type(template) ~= "string" then
    template = "Requires %s - %s"
  end
  local pattern = string.gsub(escapedPattern(template), "%%%%s", "(.+)")
  return "^" .. pattern .. "$"
end

local function standingOf(label)
  for level = 1, STANDING_LEVELS do
    if _G["FACTION_STANDING_LABEL" .. level] == label or _G["FACTION_STANDING_LABEL" .. level .. "_FEMALE"] == label then
      return level
    end
  end
  return false
end

local function reputationRequirement(itemId)
  local data = C_TooltipInfo.GetItemByID(itemId)
  if type(data) ~= "table" or type(data.lines) ~= "table" or #data.lines == 0 then
    return nil
  end
  for _, line in ipairs(data.lines) do
    local faction, label = string.match(line.leftText or "", scan.pattern)
    if faction then
      return { faction = faction, label = label, standing = standingOf(label) }
    end
  end
  return false
end

local function reportProgress()
  local step = math.floor(scan.done * PROGRESS_STEPS / scan.total)
  if step > scan.reportedStep and step < PROGRESS_STEPS then
    scan.reportedStep = step
    say(step * 10 .. "% (" .. scan.done .. " of " .. scan.total .. " items)")
  end
end

local function recordResult(itemId, answered)
  if not answered then
    scan.results[itemId] = NO_ANSWER
    scan.unanswered = scan.unanswered + 1
    return
  end
  local requirement = reputationRequirement(itemId)
  if requirement == nil then
    scan.results[itemId] = NO_ANSWER
    scan.unanswered = scan.unanswered + 1
  elseif requirement then
    scan.results[itemId] = requirement
    scan.found = scan.found + 1
  else
    scan.results[itemId] = NO_REQUIREMENT
  end
end

local function finishItem(itemId, answered)
  if scan.pending[itemId] then
    scan.pending[itemId] = nil
    scan.waiting = scan.waiting - 1
  end
  recordResult(itemId, answered)
  scan.done = scan.done + 1
  reportProgress()
end

local function finishScan()
  scan.ticker:Cancel()
  local version, build = GetBuildInfo()
  ForeverPlannerScannerDB = ForeverPlannerScannerDB or {}
  ForeverPlannerScannerDB.items = {
    scannerVersion = SCANNER_VERSION,
    gameVersion = version,
    gameBuild = build,
    scannedAt = time(),
    total = scan.total,
    results = scan.results
  }
  local seconds = math.floor(GetTime() - scan.startedAt + 0.5)
  say("finished: " .. scan.total .. " items in " .. seconds .. " seconds, " .. scan.found .. " need a reputation, " .. scan.unanswered .. " didn't answer. Type /reload to save the results.")
  scan = nil
end

local function expireSlowAnswers()
  local now = GetTime()
  for itemId, askedAt in pairs(scan.pending) do
    if C_Item.IsItemDataCachedByID(itemId) then
      finishItem(itemId, true)
    elseif now - askedAt > ANSWER_TIMEOUT_SECONDS then
      finishItem(itemId, false)
    end
  end
end

local function askForMore()
  while scan.next <= scan.total and scan.waiting < CONCURRENT_REQUESTS do
    local itemId = scan.list[scan.next]
    scan.next = scan.next + 1
    if C_Item.IsItemDataCachedByID(itemId) then
      finishItem(itemId, true)
    else
      scan.pending[itemId] = GetTime()
      scan.waiting = scan.waiting + 1
      C_Item.RequestLoadItemDataByID(itemId)
    end
  end
end

local function tick()
  expireSlowAnswers()
  askForMore()
  if scan.done >= scan.total then
    finishScan()
  end
end

local function onItemLoaded(itemId, succeeded)
  if scan and scan.pending[itemId] then
    finishItem(itemId, succeeded)
  end
end

local function lastResults()
  if type(ForeverPlannerScannerDB) ~= "table" or type(ForeverPlannerScannerDB.items) ~= "table" or type(ForeverPlannerScannerDB.items.results) ~= "table" then
    return {}
  end
  return ForeverPlannerScannerDB.items.results
end

local function unscannedCount()
  if type(ForeverPlannerScanList) ~= "table" or type(ForeverPlannerScanList.items) ~= "table" then
    return 0
  end
  local results = lastResults()
  local count = 0
  for _, itemId in ipairs(ForeverPlannerScanList.items) do
    if results[itemId] == nil then
      count = count + 1
    end
  end
  return count
end

local function remindIfNeeded()
  local count = unscannedCount()
  if count == 0 or scan then
    return
  end
  local what = count .. " listed items haven't"
  if count == 1 then
    what = "1 listed item hasn't"
  end
  say(what .. " been scanned yet. Type /fpscan when you have a minute, then /reload.")
end

local function onEvent(_, event, ...)
  if event == "ITEM_DATA_LOAD_RESULT" then
    onItemLoaded(...)
  elseif event == "PLAYER_LOGIN" then
    C_Timer.After(REMINDER_DELAY_SECONDS, remindIfNeeded)
  end
end

local function canScan()
  return type(C_Item) == "table"
    and type(C_Item.RequestLoadItemDataByID) == "function"
    and type(C_Item.IsItemDataCachedByID) == "function"
    and type(C_TooltipInfo) == "table"
    and type(C_TooltipInfo.GetItemByID) == "function"
end

local function startScan()
  if type(ForeverPlannerScanList) ~= "table" or type(ForeverPlannerScanList.items) ~= "table" or #ForeverPlannerScanList.items == 0 then
    say("the item list is empty. Run tools/build-scan-list.js and restart the game.")
    return
  end
  if not canScan() then
    say("this game client can't load items or read their tooltips, so nothing was scanned.")
    return
  end
  scan = {
    list = ForeverPlannerScanList.items,
    total = #ForeverPlannerScanList.items,
    next = 1,
    pending = {},
    waiting = 0,
    done = 0,
    found = 0,
    unanswered = 0,
    reportedStep = 0,
    results = {},
    pattern = requirementPattern(),
    startedAt = GetTime()
  }
  say("reading " .. scan.total .. " items. Progress every 10%; stay logged in.")
  scan.ticker = C_Timer.NewTicker(TICK_SECONDS, tick)
end

local function scanCommand()
  if scan then
    say("still scanning: " .. scan.done .. " of " .. scan.total .. " items.")
    return
  end
  startScan()
end

SLASH_FOREVERPLANNERSCANNER1 = "/fpscan"
SlashCmdList.FOREVERPLANNERSCANNER = scanCommand

frame:SetScript("OnEvent", onEvent)
pcall(frame.RegisterEvent, frame, "ITEM_DATA_LOAD_RESULT")
pcall(frame.RegisterEvent, frame, "PLAYER_LOGIN")
