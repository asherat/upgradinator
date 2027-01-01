export function toBase32(value: number): string {
  return value.toString(32).toUpperCase();
}

function priceRow(itemId: number, copper: number, listed: number): string {
  return "{" + itemId + "," + toBase32(copper) + "," + toBase32(listed) + "," + toBase32(copper) + "}";
}

export const CHARACTER_NAME = "Testa Hero";

const appData = [
  'if (...) ~= "TradeSkillMaster" then return end',
  'select(2, ...).LoadAppData("AUCTIONDB_NON_COMMODITY_DATA","PvP-Horde",[[return {downloadTime=1795695716,fields={"itemString","minBuyout","numAuctions","marketValueRecent"},data={' + [priceRow(2589, 120, 40), priceRow(2592, 300, 25), priceRow(4306, 900, 12), priceRow(4338, 1500, 8), priceRow(14047, 2500, 5), priceRow(8118, 9000, 3), priceRow(10938, 400, 20), priceRow(10940, 150, 60)].join(",") + "}}]]) --<x>",
  'select(2, ...).LoadAppData("APP_INFO","Global",[[return {version="1.0.15"}]]) --<x>'
].join("\r\n");

const plannerSave = [
  "",
  "UpgradinatorDB = {",
  "[\"characters\"] = {",
  "[\"Testa-Hero\"] = {",
  "[\"savedAt\"] = 1795956253,",
  "[\"level\"] = 44,",
  "[\"money\"] = 1234567,",
  "[\"character\"] = {",
  "[\"name\"] = \"Testa\",",
  "[\"surname\"] = \"Hero\",",
  "[\"guid\"] = \"Player-1234-0012D687\",",
  "[\"className\"] = \"Druid\",",
  "[\"classFile\"] = \"DRUID\",",
  "[\"raceName\"] = \"Tauren\",",
  "[\"factionGroup\"] = \"Horde\",",
  "[\"factionName\"] = \"Horde\",",
  "},",
  "[\"gameRules\"] = {",
  "[\"pvp\"] = true,",
  "},",
  "[\"equipment\"] = {",
  "[\"BACK\"] = \"|cnIQ2:|Hitem:200::::::::44:1484::1::1:28:5245:::::|h[Hawk Cloak]|h|r\",",
  "},",
  "[\"talents\"] = {",
  "[\"activeGroup\"] = 1,",
  "[\"groups\"] = {",
  "{", "[\"points\"] = {", "4,", "31,", "0,", "},", "},",
  "},",
  "},",
  "[\"professions\"] = {",
  "{", "[\"name\"] = \"First Aid\",", "[\"skillPoints\"] = 1,", "[\"recipeIds\"] = {", "},", "},",
  "},",
  "[\"completedQuestIds\"] = {", "2,", "},",
  "},",
  "},",
  "[\"dataVersion\"] = 1,",
  "[\"addonVersion\"] = \"0.2.0\",",
  "}",
  ""
].join("\r\n");

export const WOW_FILES: Record<string, string> = {
  "Interface/AddOns/TradeSkillMaster/AppData.lua": appData,
  "WTF/Account/Account1/SavedVariables/Upgradinator.lua": plannerSave
};
