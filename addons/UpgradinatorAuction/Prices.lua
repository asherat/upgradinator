local _, addon = ...

local MILLISECONDS = 1000

local tsmPrices = {}

addon.priceSource = tsmPrices

local function valueOf(key, itemString)
  return (TSM_API.GetCustomPriceValue(key, itemString))
end

local function priceOf(itemId)
  local itemString = "i:" .. itemId
  return addon.rules:itemPrice({
    minBuyout = valueOf("DBMinBuyout", itemString),
    numAuctions = valueOf("DBNumAuctions", itemString),
    marketValue = valueOf("DBMarket", itemString),
    marketValueRecent = valueOf("DBRecent", itemString)
  })
end

function tsmPrices.problem()
  if type(TSM_API) ~= "table" then
    return "TradeSkillMaster isn't running, so there are no prices."
  end
  if TSM_API.GetAuctionDBUpdateTimes() == nil then
    return "TradeSkillMaster has no prices for this auction house. Restart the TSM desktop app, then /reload."
  end
  return nil
end

function tsmPrices.read(itemIds)
  local prices = {}
  for _, itemId in ipairs(itemIds) do
    prices[itemId] = priceOf(itemId)
    addon.breathe()
  end
  return { prices = prices, downloadedAt = TSM_API.GetAuctionDBUpdateTimes() * MILLISECONDS }
end
