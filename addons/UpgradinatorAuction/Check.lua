local _, addon = ...

local PLAYSTYLES = { "questing", "dungeons" }
local OTHER_ENCHANTERS = { false, true }

local check = {}

addon.check = check

local function savedRow(options)
  local candidate = options.best
  local buy = candidate.buy
  return {
    slot = options.slotDefinition.key,
    itemId = candidate.item.id,
    suffix = candidate.item.suffix and candidate.item.suffix.name,
    level = candidate.availableLevel,
    gain = candidate.gain,
    itemCost = buy.itemCost,
    wornUntil = buy.wornUntil,
    worn = buy.worn,
    anySuffix = buy.anySuffix,
    source = buy.source and buy.source.type,
    enchantId = buy.enchant and buy.enchant.enchantId,
    enchantCost = buy.enchant and buy.enchant.cost,
    maker = buy.enchant and buy.enchant.maker.kind
  }
end

local function savedRows(loaded, player, usesOtherEnchanters)
  local rows = {}
  for index, options in ipairs(addon.buyList.options(loaded, player, usesOtherEnchanters)) do
    rows[index] = savedRow(options)
  end
  return rows
end

local function asPlayer(player, spec, playstyle)
  return {
    character = { slug = player.character.slug, displayName = player.character.displayName, hiddenItemIds = {}, spec = spec, playstyle = playstyle },
    snapshot = player.snapshot
  }
end

local function addLists(lists, loaded, player, spec)
  for _, playstyle in ipairs(PLAYSTYLES) do
    for _, usesOtherEnchanters in ipairs(OTHER_ENCHANTERS) do
      lists[#lists + 1] = {
        slug = player.character.slug,
        level = player.snapshot.level,
        spec = spec,
        playstyle = playstyle,
        usesOtherEnchanters = usesOtherEnchanters,
        rows = savedRows(loaded, asPlayer(player, spec, playstyle), usesOtherEnchanters)
      }
    end
  end
end

function check.run()
  local loaded = addon.buyList.load()
  local lists = {}
  for _, player in ipairs(loaded.players) do
    for _, spec in ipairs(addon.rules:talentSpecsOf(player.snapshot)) do
      addLists(lists, loaded, player, spec)
    end
  end
  return { lists = lists, pricesFrom = loaded.folder.tsm.downloadedAt, gameBuild = select(2, GetBuildInfo()) }
end
