export const FAKE_WINDOWS = `
UIParent = {}
UISpecialFrames = {}
ITEM_QUALITY_COLORS = {}
for quality = 0, 5 do
  ITEM_QUALITY_COLORS[quality] = { hex = "|cffa0000" .. quality }
end

tinsert = table.insert
date = os.date

function strtrim(text)
  return (string.gsub(string.gsub(text, "^%s+", ""), "%s+$", ""))
end

function debugprofilestop()
  return os.clock() * 1000
end

local drawn = {}

local function kind(parent, names)
  local methods = setmetatable({}, { __index = parent })
  for _, name in ipairs(names) do
    methods[name] = function() end
  end
  return methods
end

local Region = kind(nil, { "SetSize", "SetWidth", "SetHeight", "SetPoint", "ClearAllPoints" })

function Region:Show()
  self.hidden = false
end

function Region:Hide()
  self.hidden = true
end

function Region:IsShown()
  return not self.hidden
end

local FontString = kind(Region, { "SetJustifyH", "SetWordWrap" })

function FontString:SetText(text)
  self.text = text
end

local Texture = kind(Region, { "SetTexture" })
local WindowFrame = kind(Region, { "EnableMouse", "SetMovable", "RegisterForDrag", "StartMoving", "StopMovingOrSizing", "SetFrameStrata" })

local function drawnOn(parent, methods, template)
  local made = setmetatable({ parent = parent, scripts = {}, template = template }, { __index = methods })
  drawn[#drawn + 1] = made
  return made
end

function WindowFrame:CreateFontString(_, _, font)
  assert(type(font) == "string", "a font string needs a font")
  return drawnOn(self, FontString)
end

function WindowFrame:CreateTexture()
  return drawnOn(self, Texture)
end

function WindowFrame:SetScript(name, handler)
  assert(type(handler) == "function", name .. " needs a function")
  self.scripts[name] = handler
end

local Button = kind(WindowFrame, { "LockHighlight", "UnlockHighlight" })
Button.SetText = FontString.SetText

function Button:LockHighlight()
  self.isChosen = true
end

function Button:UnlockHighlight()
  self.isChosen = false
end

local CheckButton = kind(Button, {})

function CheckButton:GetChecked()
  return self.isChecked == true
end

local KINDS = {
  Frame = WindowFrame,
  Button = Button,
  CheckButton = CheckButton,
  ScrollFrame = kind(WindowFrame, { "SetScrollChild" }),
  BackdropTemplate = kind(WindowFrame, { "SetBackdrop", "SetBackdropColor" })
}

function CreateFrame(type, name, parent, template)
  local made = drawnOn(parent, KINDS[template] or assert(KINDS[type], "no frame of type " .. type), template)
  if name then
    _G[name] = made
  end
  return made
end

tooltipItem = nil
GameTooltip = {}

function GameTooltip:SetOwner()
end

function GameTooltip:SetItemByID(itemId)
  tooltipItem = itemId
end

function GameTooltip:Show()
end

function GameTooltip:Hide()
  tooltipItem = nil
end

local function isVisible(region)
  while region ~= nil and region ~= UIParent do
    if region.hidden then
      return false
    end
    region = region.parent
  end
  return true
end

local function plain(text)
  return (string.gsub(string.gsub(text, "|c%x%x%x%x%x%x%x%x", ""), "|r", ""))
end

function shownTexts()
  local texts = {}
  for _, region in ipairs(drawn) do
    if region.text and region.text ~= "" and isVisible(region) then
      texts[#texts + 1] = plain(region.text)
    end
  end
  return table.concat(texts, "\\n")
end

function chosenButtons()
  local labels = {}
  for _, region in ipairs(drawn) do
    if region.isChosen and isVisible(region) then
      labels[#labels + 1] = region.text
    end
  end
  return table.concat(labels, ", ")
end

function clickButton(label)
  for _, region in ipairs(drawn) do
    if region.text == label and region.scripts.OnClick and isVisible(region) then
      region.scripts.OnClick(region)
      return
    end
  end
  error("no button says " .. label)
end

function tickBox()
  for _, region in ipairs(drawn) do
    if region.template == "UICheckButtonTemplate" then
      region.isChecked = not region.isChecked
      region.scripts.OnClick(region)
      return
    end
  end
  error("no check box")
end

function hoverFirstItem()
  for _, region in ipairs(drawn) do
    if region.itemId and region.scripts.OnEnter and isVisible(region) then
      region.scripts.OnEnter(region)
      return
    end
  end
  error("no item to hover")
end
`;
