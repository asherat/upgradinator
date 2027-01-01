local _, addon = ...

local MILLISECONDS = 1000

local tsmPrices = {}

addon.priceSource = tsmPrices

local function valueOf(key, itemString)
  return TSM_API.GetCustomPriceValue(key, itemString) or 0
end

local function usualPrice(itemString)
  local market = valueOf("DBMarket", itemString)
  if market > 0 then
    return market
  end
  return valueOf("DBRecent", itemString)
end

local function priceOf(itemId)
  local itemString = "i:" .. itemId
  local price = { buyNow = valueOf("DBMinBuyout", itemString), listed = valueOf("DBNumAuctions", itemString), usual = usualPrice(itemString) }
  if price.buyNow == 0 or price.listed == 0 then
    price.buyNow = 0
    price.listed = 0
  end
  if price.buyNow == 0 and price.usual == 0 then
    return nil
  end
  return price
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
  return { prices = prices, isEmpty = false, downloadedAt = TSM_API.GetAuctionDBUpdateTimes() * MILLISECONDS }
end
