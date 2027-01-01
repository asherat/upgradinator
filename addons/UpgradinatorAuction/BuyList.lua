local _, addon = ...

local buyList = {}
local prices = nil
local questie = nil

addon.buyList = buyList

local function readPrices()
  if prices == nil then
    prices = addon.priceSource.read(addon.catalog.itemIds())
  end
  return prices
end

local function readVendors()
  if questie == nil then
    questie = addon.vendors.read()
  end
  return questie
end

function buyList.load()
  local held = addon.characters.itemIds()
  addon.catalog.load()
  local known = readPrices()
  local function isWanted(itemId)
    return held[itemId] == true or known.prices[itemId] ~= nil
  end
  addon.catalog.useItems(isWanted)
  addon.rules:forgetAllEntries()
  local players, inventory = addon.characters.read()
  return { players = players, folder = { tsm = known, inventory = inventory, questie = readVendors() } }
end

function buyList.options(loaded, player, usesOtherEnchanters)
  return addon.rules:plannedBuys(player.snapshot, player.character, loaded.folder, usesOtherEnchanters).allOptions
end

local function money(copper)
  return addon.rules:formatMoney(addon.rules:roundedMoney(copper))
end

local function isYours(buy)
  return buy.source ~= nil and buy.source.type == "owned"
end

local function itemPriceText(buy)
  if isYours(buy) then
    return "Yours"
  end
  if buy.itemCost == nil then
    return ""
  end
  if buy.anySuffix then
    return "from " .. money(buy.itemCost)
  end
  return money(buy.itemCost)
end

local function enchantPriceText(enchant)
  if enchant == nil then
    return ""
  end
  if enchant.maker.kind == "owned" then
    return "Yours"
  end
  return "+ " .. money(enchant.cost)
end

local function heldText(source)
  if source.holder then
    return source.holder .. " has it in the " .. source.place
  end
  return "in your " .. source.place
end

local MAKER_TEXTS = { self = ", you can make it", other = ", by another enchanter" }

local function makerText(maker)
  if maker.kind == "alt" then
    return ", by " .. maker.name
  end
  if maker.kind == "owned" then
    return ", " .. heldText(maker.source)
  end
  return MAKER_TEXTS[maker.kind] or ""
end

local function enchantText(candidate)
  local enchant = candidate.buy.enchant
  if enchant ~= nil then
    return "+ " .. enchant.name .. makerText(enchant.maker)
  end
  return ""
end

local function placeText(buy)
  if buy.worn then
    return "worn now"
  end
  if isYours(buy) then
    return heldText(buy.source)
  end
  if buy.source == nil then
    return ""
  end
  if buy.source.type == "vendor" then
    return "sold by " .. buy.source.npc .. ", " .. buy.source.zone
  end
  return "you can make it"
end

local function wearText(candidate, snapshot)
  local start = "Now"
  if candidate.availableLevel > snapshot.level then
    start = tostring(candidate.availableLevel)
  end
  local wornUntil = candidate.buy.wornUntil
  if wornUntil <= math.max(candidate.availableLevel, snapshot.level) then
    return start
  end
  return start .. " to " .. wornUntil
end

local function gainText(player, options)
  local rules = addon.rules
  local candidate = options.best
  local unit = rules:specPreset(rules:activeSpec(player.character, player.snapshot)).unit
  if candidate.gain <= 0 then
    return "", candidate.gain .. " " .. unit
  end
  local weights = rules:characterWeights(player.character, player.snapshot)
  local baseline = rules:shareBaseline(options.slotDefinition, player.snapshot, rules:isTwoHanded(candidate.item), weights)
  local share = math.floor(rules:slotShare(candidate.gain, baseline) * 100 + 0.5)
  return "+" .. share .. "%", "+" .. candidate.gain .. " " .. unit
end

function buyList.row(player, options)
  local candidate = options.best
  local share, amount = gainText(player, options)
  return {
    slot = options.slotDefinition.label,
    itemId = candidate.item.id,
    name = candidate.item.name,
    quality = candidate.item.quality,
    place = placeText(candidate.buy),
    enchant = enchantText(candidate),
    price = itemPriceText(candidate.buy),
    enchantPrice = enchantPriceText(candidate.buy.enchant),
    share = share,
    amount = amount,
    wear = wearText(candidate, player.snapshot),
    level = candidate.availableLevel
  }
end

function buyList.rows(player, allOptions)
  local rows = {}
  for index, options in ipairs(allOptions) do
    rows[index] = buyList.row(player, options)
  end
  return rows
end
