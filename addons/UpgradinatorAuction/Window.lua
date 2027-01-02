local _, addon = ...

local WIDTH = 800
local HEIGHT = 560
local EDGE = 14
local SIDE_WIDTH = 170
local ROW_HEIGHT = 36
local HEADER_HEIGHT = 24
local BUTTON_HEIGHT = 22
local CHECK_MILLISECONDS = 80
local CHAT_PREFIX = "|cff33ff99Upgradinator:|r "
local QUALITY_NUMBERS = { POOR = 0, COMMON = 1, UNCOMMON = 2, RARE = 3, EPIC = 4, LEGENDARY = 5 }
local BACKDROP = {
  bgFile = "Interface\\Tooltips\\UI-Tooltip-Background",
  edgeFile = "Interface\\Tooltips\\UI-Tooltip-Border",
  tile = true,
  tileSize = 16,
  edgeSize = 16,
  insets = { left = 4, right = 4, top = 4, bottom = 4 }
}
local COLUMNS = {
  { key = "slot", x = 0, width = 84 },
  { key = "name", x = 120, width = 250 },
  { key = "price", x = 376, width = 90 },
  { key = "share", x = 472, width = 62 },
  { key = "wear", x = 538, width = 70 }
}
local SECOND_LINES = { name = "detail", price = "enchantPrice", share = "amount" }

local window = nil
local loaded = nil
local selected = nil
local usesOtherEnchanters = false
local isChecking = false

local function say(text)
  print(CHAT_PREFIX .. text)
end

local function textIn(parent, font, width)
  local created = parent:CreateFontString(nil, "OVERLAY", font)
  created:SetJustifyH("LEFT")
  created:SetWordWrap(false)
  if width then
    created:SetWidth(width)
  end
  return created
end

local function buttonIn(parent, width)
  local button = CreateFrame("Button", nil, parent, "UIPanelButtonTemplate")
  button:SetSize(width, BUTTON_HEIGHT)
  return button
end

local function markChosen(button, isChosen)
  if isChosen then
    button:LockHighlight()
  else
    button:UnlockHighlight()
  end
end

local function showStatus(text)
  window.status:SetText(text)
end

local function showFailure(problem)
  showStatus("Something went wrong: " .. tostring(problem))
end

local function itemColor(quality)
  local color = ITEM_QUALITY_COLORS[QUALITY_NUMBERS[quality] or 1]
  return color and color.hex or "|cffffffff"
end

local function joined(first, second)
  if first ~= "" and second ~= "" then
    return first .. ", " .. second
  end
  return first .. second
end

local function rowFrame(index)
  local frame = window.rows[index]
  if frame then
    return frame
  end
  frame = CreateFrame("Frame", nil, window.content)
  frame:SetSize(WIDTH - SIDE_WIDTH - 4 * EDGE, ROW_HEIGHT)
  frame.icon = frame:CreateTexture(nil, "ARTWORK")
  frame.icon:SetSize(28, 28)
  frame.icon:SetPoint("LEFT", 86, 0)
  frame.header = textIn(frame, "GameFontNormal")
  frame.header:SetPoint("LEFT", 0, 0)
  for _, column in ipairs(COLUMNS) do
    frame[column.key] = textIn(frame, "GameFontHighlightSmall", column.width)
    frame[column.key]:SetPoint("TOPLEFT", column.x, -5)
    local second = SECOND_LINES[column.key]
    if second then
      frame[second] = textIn(frame, "GameFontDisableSmall", column.width)
      frame[second]:SetPoint("TOPLEFT", column.x, -19)
    end
  end
  local function showTooltip()
    if frame.itemId then
      GameTooltip:SetOwner(frame, "ANCHOR_RIGHT")
      GameTooltip:SetItemByID(frame.itemId)
      GameTooltip:Show()
    end
  end
  local function hideTooltip()
    GameTooltip:Hide()
  end
  frame:EnableMouse(true)
  frame:SetScript("OnEnter", showTooltip)
  frame:SetScript("OnLeave", hideTooltip)
  window.rows[index] = frame
  return frame
end

local function clearRow(frame)
  frame.itemId = nil
  frame.icon:Hide()
  frame.header:SetText("")
  for _, column in ipairs(COLUMNS) do
    frame[column.key]:SetText("")
  end
  for _, second in pairs(SECOND_LINES) do
    frame[second]:SetText("")
  end
end

local function placeRow(index, top)
  local frame = rowFrame(index)
  clearRow(frame)
  frame:ClearAllPoints()
  frame:SetPoint("TOPLEFT", 0, -top)
  frame:Show()
  return frame
end

local function levelTitle(level, snapshot)
  if level <= snapshot.level then
    return "Now"
  end
  return "Wait for level " .. level
end

local function fillRow(frame, row)
  frame.itemId = row.itemId
  frame.icon:SetTexture(select(5, C_Item.GetItemInfoInstant(row.itemId)))
  frame.icon:Show()
  frame.slot:SetText(row.slot)
  frame.name:SetText(itemColor(row.quality) .. row.name .. "|r")
  frame.detail:SetText(joined(row.enchant, row.place))
  frame.price:SetText(row.price)
  frame.enchantPrice:SetText(row.enchantPrice)
  frame.share:SetText(row.share)
  frame.amount:SetText(row.amount)
  frame.wear:SetText(row.wear)
end

local function hideRowsFrom(first)
  for index = first, #window.rows do
    window.rows[index]:Hide()
  end
end

local function showRows(rows)
  local top = 0
  local used = 0
  local shownTitle = nil
  for _, row in ipairs(rows) do
    local title = levelTitle(row.level, selected.snapshot)
    if title ~= shownTitle then
      used = used + 1
      placeRow(used, top).header:SetText(title)
      top = top + HEADER_HEIGHT
      shownTitle = title
    end
    used = used + 1
    fillRow(placeRow(used, top), row)
    top = top + ROW_HEIGHT
  end
  hideRowsFrom(used + 1)
  window.content:SetHeight(math.max(top, 1))
end

local function pricesFrom()
  local text = "TradeSkillMaster's prices from " .. date("%H:%M", loaded.folder.tsm.downloadedAt / 1000)
  if loaded.folder.questie == nil then
    return text .. ". Without Questie, vendors aren't counted."
  end
  return text
end

local function showList(rows)
  showRows(rows)
  if #rows == 0 then
    showStatus("Nothing worth buying right now. " .. pricesFrom())
  else
    showStatus(pricesFrom())
  end
end

local function computeList()
  hideRowsFrom(1)
  showStatus("Working it out...")
  local function work()
    return addon.buyList.rows(selected, addon.buyList.options(loaded, selected, usesOtherEnchanters))
  end
  addon.slices.start(work, showList, showFailure)
end

local showChoices

local function choiceButton(index)
  local button = window.choices[index]
  if button == nil then
    button = buttonIn(window, 120)
    if index == 1 then
      button:SetPoint("TOPLEFT", SIDE_WIDTH + 2 * EDGE, -40)
    else
      button:SetPoint("LEFT", window.choices[index - 1], "RIGHT", 4, 0)
    end
    window.choices[index] = button
  end
  return button
end

local function addPlaystyles(choices)
  local rules = addon.rules
  local playstyles = addon.ruleData.GAME_RULES.playstyles
  for _, key in ipairs({ "questing", "dungeons" }) do
    local label = playstyles[key].label
    if playstyles[key].pvpRulesetLabel and rules:isPvpRuleset(selected.snapshot) then
      label = playstyles[key].pvpRulesetLabel
    end
    choices[#choices + 1] = { label = label, field = "playstyle", value = key, isChosen = rules:characterPlaystyle(selected.character) == key }
  end
end

local function addSpecs(choices)
  local rules = addon.rules
  local specs = rules:talentSpecsOf(selected.snapshot)
  for _, spec in ipairs(specs) do
    if #specs > 1 then
      choices[#choices + 1] = { label = rules:specLabel(rules:inFeralForm(selected.character, spec)), field = "spec", value = spec, isChosen = rules:chosenTalentSpec(selected.character, selected.snapshot) == spec }
    end
  end
  if rules:hasFeralSpec(selected.snapshot) then
    local isBear = selected.character.feralForm == "bear"
    choices[#choices + 1] = { label = "Cat", field = "feralForm", value = "cat", isChosen = not isBear }
    choices[#choices + 1] = { label = "Bear", field = "feralForm", value = "bear", isChosen = isBear }
  end
end

function showChoices()
  local choices = {}
  addPlaystyles(choices)
  addSpecs(choices)
  for index, choice in ipairs(choices) do
    local button = choiceButton(index)
    local function choose()
      selected.character[choice.field] = choice.value
      showChoices()
      computeList()
    end
    button:SetWidth(520 / math.max(#choices, 4))
    button:SetText(choice.label)
    button:SetScript("OnClick", choose)
    markChosen(button, choice.isChosen)
    button:Show()
  end
  for index = #choices + 1, #window.choices do
    window.choices[index]:Hide()
  end
end

local function characterButton(index)
  local button = window.characters[index]
  if button == nil then
    button = buttonIn(window, SIDE_WIDTH)
    button:SetPoint("TOPLEFT", EDGE, -40 - (index - 1) * (BUTTON_HEIGHT + 4))
    window.characters[index] = button
  end
  return button
end

local function showCharacters()
  for index, player in ipairs(loaded.players) do
    local button = characterButton(index)
    local function choose()
      selected = player
      showCharacters()
      showChoices()
      computeList()
    end
    button:SetText(player.character.displayName .. " (" .. player.snapshot.level .. ")")
    button:SetScript("OnClick", choose)
    markChosen(button, player == selected)
    button:Show()
  end
  for index = #loaded.players + 1, #window.characters do
    window.characters[index]:Hide()
  end
end

local function sameCharacter(players, slug)
  for _, player in ipairs(players) do
    if player.character.slug == slug then
      return player
    end
  end
  return players[1]
end

local function showLoaded(result)
  local before = selected and selected.character
  loaded = result
  selected = sameCharacter(loaded.players, before and before.slug)
  if selected == nil then
    showStatus("Upgradinator hasn't saved this character yet. Try again in a few seconds.")
    return
  end
  if before and before.slug == selected.character.slug then
    selected.character = before
  end
  showCharacters()
  showChoices()
  computeList()
end

local function reload()
  hideRowsFrom(1)
  local problem = addon.priceSource.problem()
  if problem then
    showStatus(problem)
    return
  end
  showStatus("Reading prices and gear...")
  addon.slices.start(addon.buyList.load, showLoaded, showFailure)
end

local function addOtherEnchanters()
  local box = CreateFrame("CheckButton", nil, window, "UICheckButtonTemplate")
  box:SetSize(24, 24)
  box:SetPoint("BOTTOMRIGHT", -210, EDGE - 5)
  local label = textIn(window, "GameFontHighlightSmall")
  label:SetPoint("LEFT", box, "RIGHT", 2, 0)
  label:SetText("Use other players' enchanters")
  local function toggled()
    usesOtherEnchanters = box:GetChecked() == true
    if selected then
      computeList()
    end
  end
  box:SetScript("OnClick", toggled)
end

local function addList()
  local scroll = CreateFrame("ScrollFrame", "UpgradinatorAuctionScroll", window, "UIPanelScrollFrameTemplate")
  scroll:SetPoint("TOPLEFT", SIDE_WIDTH + 2 * EDGE, -72)
  scroll:SetPoint("BOTTOMRIGHT", -34, 40)
  window.content = CreateFrame("Frame", nil, scroll)
  window.content:SetSize(WIDTH - SIDE_WIDTH - 4 * EDGE, 1)
  scroll:SetScrollChild(window.content)
end

local function createWindow()
  window = CreateFrame("Frame", "UpgradinatorAuctionWindow", UIParent, "BackdropTemplate")
  window.rows = {}
  window.choices = {}
  window.characters = {}
  window:SetSize(WIDTH, HEIGHT)
  window:SetPoint("CENTER")
  window:SetFrameStrata("HIGH")
  window:SetBackdrop(BACKDROP)
  window:SetBackdropColor(0.06, 0.06, 0.08, 0.96)
  window:SetMovable(true)
  window:EnableMouse(true)
  window:RegisterForDrag("LeftButton")
  window:SetScript("OnDragStart", window.StartMoving)
  window:SetScript("OnDragStop", window.StopMovingOrSizing)
  tinsert(UISpecialFrames, "UpgradinatorAuctionWindow")
  local title = textIn(window, "GameFontNormalLarge")
  title:SetPoint("TOPLEFT", EDGE, -EDGE)
  title:SetText("Upgradinator: Buy and enchant")
  CreateFrame("Button", nil, window, "UIPanelCloseButton"):SetPoint("TOPRIGHT", 0, 0)
  window.status = textIn(window, "GameFontHighlightSmall", 520)
  window.status:SetPoint("BOTTOMLEFT", EDGE, EDGE)
  addList()
  addOtherEnchanters()
  window:Hide()
end

local function toggleWindow()
  if isChecking then
    say("Still working out every list. Wait for the next message.")
    return
  end
  if window == nil then
    createWindow()
  end
  if window:IsShown() then
    window:Hide()
    return
  end
  window:Show()
  reload()
end

local function runCheck()
  local problem = addon.priceSource.problem()
  if problem then
    say(problem)
    return
  end
  if window then
    window:Hide()
  end
  local function saved(result)
    isChecking = false
    UpgradinatorAuctionDB = result
    say("Saved " .. #result.lists .. " lists. Now type /reload.")
  end
  local function failed(reason)
    isChecking = false
    UpgradinatorAuctionDB = { problem = tostring(reason) }
    say("The check failed: " .. tostring(reason) .. ". Type /reload, so it can be looked into.")
  end
  isChecking = true
  UpgradinatorAuctionDB = { problem = "unfinished" }
  say("Working out every list. The game stutters for about half a minute. Wait for the next message before you reload.")
  addon.slices.start(addon.check.run, saved, failed, CHECK_MILLISECONDS)
end

local function onSlashCommand(message)
  if strtrim(message or "") == "check" then
    runCheck()
  else
    toggleWindow()
  end
end

SLASH_UPGRADINATORAUCTION1 = "/upbuy"
SlashCmdList.UPGRADINATORAUCTION = onSlashCommand
