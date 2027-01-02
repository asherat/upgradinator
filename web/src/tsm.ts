import type { AddonFiles, AuctionPrices, DisenchantMaterial, DisenchantSource, DisenchantTable, ItemPrice, PriceSource } from "./price-source.ts";
import type { PriceScope } from "./types.ts";
import type { FileContents } from "./wow-folder.ts";

interface FilePlace {
  addonName: string;
  fileName: string;
}

const PRICE_PLACES: FilePlace[] = [
  { addonName: "TradeSkillMaster", fileName: "AppData.lua" },
  { addonName: "TradeSkillMaster_AppHelper", fileName: "AppData.lua" }
];
const DISENCHANT_PLACE: FilePlace = { addonName: "TradeSkillMaster", fileName: "LibTSMData/Destroy/Disenchant.lua" };
const NON_DISENCHANTABLE_PLACE: FilePlace = { addonName: "TradeSkillMaster", fileName: "LibTSMData/Item/NonDisenchantable.lua" };

export const TSM_FILE_PLACES: FilePlace[] = PRICE_PLACES.concat(DISENCHANT_PLACE, NON_DISENCHANTABLE_PLACE);

export type TsmPriceRow = Record<string, number>;

interface TsmPriceSet {
  setName: string;
  scope: string;
  downloadTime: number;
  rows: Record<string, TsmPriceRow>;
}

const LINE_PATTERN = /\.\w+\("([A-Z_]+)","([^"]+)",\[\[return (.*)\]\]\)/;
const FIELDS_PATTERN = /fields=\{([^}]*)\}/;
const DOWNLOAD_TIME_PATTERN = /downloadTime=(\d+)/;
const ROW_PATTERN = /\{([^{}]*)\}/g;
const LOCAL_SETS = ["AUCTIONDB_NON_COMMODITY_DATA", "AUCTIONDB_NON_COMMODITY_SCAN_STAT", "AUCTIONDB_NON_COMMODITY_HISTORICAL"];
const REGION_SALE_SET = "AUCTIONDB_REGION_SALE";
const SALE_RATE_FIELD = "regionSalePercent";
const SOLD_PER_DAY_FIELD = "regionSoldPerDay";
const SALE_PRICE_FIELD = "regionSale";
const SALE_RATE_SCALE = 1000;
const FOREVER_DISENCHANT_START = "DATA.Forever = {";
const DISENCHANT_MATERIAL_PATTERN = /\["i:(\d+)"\]\s*=\s*\{/g;
const DISENCHANT_SOURCE_PATTERN = /class = Disenchant\.ITEM_CLASSES\.([A-Z]+), quality = (\d+), minItemLevel = (\d+), maxItemLevel = (\d+),[^}]*?amountOfMats = ([\d.]+)/g;
const NON_DISENCHANTABLE_PATTERN = /\["i:(\d+)"\]\s*=\s*true/g;

function decodeValue(rawValue: string): number {
  return parseInt(rawValue, 32);
}

export function tsmItemId(rawItemString: string): number | null {
  const itemString = rawItemString.replace(/"/g, "");
  if (/^\d+$/.test(itemString)) {
    return Number(itemString);
  }
  const match = /^i:(\d+):*$/.exec(itemString);
  if (match !== null) {
    return Number(match[1]);
  }
  return null;
}

function parseLine(line: string): TsmPriceSet | null {
  const lineMatch = LINE_PATTERN.exec(line);
  if (lineMatch === null) {
    return null;
  }
  const body = lineMatch[3];
  const fieldsMatch = FIELDS_PATTERN.exec(body);
  if (fieldsMatch === null) {
    return null;
  }
  const fields = fieldsMatch[1].replace(/"/g, "").split(",");
  const dataStart = body.indexOf("data={");
  const rows: Record<string, TsmPriceRow> = {};
  if (dataStart !== -1) {
    const dataText = body.slice(dataStart + "data={".length);
    ROW_PATTERN.lastIndex = 0;
    let rowMatch = ROW_PATTERN.exec(dataText);
    while (rowMatch !== null) {
      const values = rowMatch[1].split(",");
      const itemId = tsmItemId(values[0]);
      if (itemId !== null) {
        const row: TsmPriceRow = {};
        for (let fieldIndex = 1; fieldIndex < fields.length && fieldIndex < values.length; fieldIndex += 1) {
          const value = decodeValue(values[fieldIndex]);
          if (Number.isFinite(value)) {
            row[fields[fieldIndex]] = value;
          }
        }
        rows[itemId] = row;
      }
      rowMatch = ROW_PATTERN.exec(dataText);
    }
  }
  let downloadTime = 0;
  const downloadTimeMatch = DOWNLOAD_TIME_PATTERN.exec(body);
  if (downloadTimeMatch !== null) {
    downloadTime = Number(downloadTimeMatch[1]) * 1000;
  }
  return { setName: lineMatch[1], scope: lineMatch[2], downloadTime: downloadTime, rows: rows };
}

function parseTsmAppData(text: string): TsmPriceSet[] {
  const sets: TsmPriceSet[] = [];
  for (const line of text.split(/\r?\n/)) {
    const parsed = parseLine(line);
    if (parsed !== null) {
      sets.push(parsed);
    }
  }
  return sets;
}

const ROLEPLAY_SPELLINGS: Record<string, string[]> = { rp: ["rp", "roleplay"], rppvp: ["rppvp", "roleplaypvp"] };

function lettersOf(text: string): string {
  return text.toLowerCase().replace(/[^a-z]/g, "");
}

function isOtherSpellingOf(scope: string, rulesetName: string, factionName: string): boolean {
  const spellings = ROLEPLAY_SPELLINGS[lettersOf(rulesetName)] || [];
  const dash = scope.lastIndexOf("-");
  if (dash === -1 || scope.slice(dash + 1).toLowerCase() !== factionName.toLowerCase()) {
    return false;
  }
  return spellings.indexOf(lettersOf(scope.slice(0, dash))) !== -1;
}

function localScopes(sets: TsmPriceSet[]): string[] {
  const scopes: string[] = [];
  for (const set of sets) {
    if (LOCAL_SETS.indexOf(set.setName) !== -1) {
      scopes.push(set.scope);
    }
  }
  return scopes;
}

function scopeForCharacter(sets: TsmPriceSet[], rulesetName: string, factionName: string): string | null {
  const wanted = (rulesetName + "-" + factionName).toLowerCase();
  const scopes = localScopes(sets);
  for (const scope of scopes) {
    if (scope.toLowerCase() === wanted) {
      return scope;
    }
  }
  for (const scope of scopes) {
    if (isOtherSpellingOf(scope, rulesetName, factionName)) {
      return scope;
    }
  }
  return null;
}

function regionSaleField(sets: TsmPriceSet[], field: string, limit: number, scale: number): Record<string, number> {
  const values: Record<string, number> = {};
  for (const set of sets) {
    if (set.setName !== REGION_SALE_SET) {
      continue;
    }
    for (const itemId of Object.keys(set.rows)) {
      const value = set.rows[itemId][field];
      if (value !== undefined) {
        values[itemId] = Math.min(limit, value / scale);
      }
    }
  }
  return values;
}

export function itemPrice(row: TsmPriceRow): ItemPrice | null {
  const price: ItemPrice = { buyNow: 0, listed: 0, usual: row.marketValue || row.marketValueRecent || 0 };
  if (row.minBuyout && row.numAuctions) {
    price.buyNow = row.minBuyout;
    price.listed = row.numAuctions;
  }
  if (!price.usual && !price.buyNow) {
    return null;
  }
  return price;
}

function itemPrices(rows: Record<string, TsmPriceRow>): Record<string, ItemPrice> {
  const prices: Record<string, ItemPrice> = {};
  for (const itemId of Object.keys(rows)) {
    const price = itemPrice(rows[itemId]);
    if (price !== null) {
      prices[itemId] = price;
    }
  }
  return prices;
}

function mergePrices(sets: TsmPriceSet[], localScope: string | null): AuctionPrices {
  const rows: Record<string, TsmPriceRow> = {};
  let newestDownload = 0;
  for (const set of sets) {
    if (LOCAL_SETS.indexOf(set.setName) === -1 || set.scope !== localScope) {
      continue;
    }
    newestDownload = Math.max(newestDownload, set.downloadTime);
    for (const itemId of Object.keys(set.rows)) {
      rows[itemId] = Object.assign(rows[itemId] || {}, set.rows[itemId]);
    }
  }
  return { prices: itemPrices(rows), isEmpty: sets.length === 0, scope: localScope, downloadedAt: newestDownload, saleRates: regionSaleField(sets, SALE_RATE_FIELD, 1, SALE_RATE_SCALE), soldPerDay: regionSaleField(sets, SOLD_PER_DAY_FIELD, Infinity, SALE_RATE_SCALE), salePrices: regionSaleField(sets, SALE_PRICE_FIELD, Infinity, 1) };
}

function foreverDisenchantText(text: string): string {
  const start = text.indexOf(FOREVER_DISENCHANT_START);
  if (start === -1) {
    return "";
  }
  const end = text.indexOf("\nDATA.", start + FOREVER_DISENCHANT_START.length);
  if (end === -1) {
    return text.slice(start);
  }
  return text.slice(start, end);
}

function disenchantSources(text: string): DisenchantSource[] {
  const sources: DisenchantSource[] = [];
  DISENCHANT_SOURCE_PATTERN.lastIndex = 0;
  let match = DISENCHANT_SOURCE_PATTERN.exec(text);
  while (match !== null) {
    sources.push({ kind: match[1].toLowerCase(), quality: Number(match[2]), minItemLevel: Number(match[3]), maxItemLevel: Number(match[4]), amount: Number(match[5]) });
    match = DISENCHANT_SOURCE_PATTERN.exec(text);
  }
  return sources;
}

export function parseDisenchantTable(disenchantText: string, nonDisenchantableText: string): DisenchantTable {
  const forever = foreverDisenchantText(disenchantText);
  const starts: { itemId: number; index: number }[] = [];
  DISENCHANT_MATERIAL_PATTERN.lastIndex = 0;
  let match = DISENCHANT_MATERIAL_PATTERN.exec(forever);
  while (match !== null) {
    starts.push({ itemId: Number(match[1]), index: match.index });
    match = DISENCHANT_MATERIAL_PATTERN.exec(forever);
  }
  const materials = starts.map(function materialAt(start, position): DisenchantMaterial {
    let end = forever.length;
    if (position + 1 < starts.length) {
      end = starts[position + 1].index;
    }
    return { itemId: start.itemId, sources: disenchantSources(forever.slice(start.index, end)) };
  });
  const excluded: number[] = [];
  NON_DISENCHANTABLE_PATTERN.lastIndex = 0;
  let excludedMatch = NON_DISENCHANTABLE_PATTERN.exec(nonDisenchantableText);
  while (excludedMatch !== null) {
    excluded.push(Number(excludedMatch[1]));
    excludedMatch = NON_DISENCHANTABLE_PATTERN.exec(nonDisenchantableText);
  }
  return { materials: materials, excluded: excluded };
}

function pricesFor(sets: TsmPriceSet[], scope: PriceScope): AuctionPrices {
  return mergePrices(sets, scopeForCharacter(sets, scope.ruleset, scope.faction));
}

export function readTsmPrices(text: string, rulesetName: string, factionName: string): AuctionPrices {
  return pricesFor(parseTsmAppData(text), { ruleset: rulesetName, faction: factionName });
}

interface FoundPlace {
  place: FilePlace;
  modifiedAt: number;
}

function newestFirst(first: FoundPlace, second: FoundPlace): number {
  return second.modifiedAt - first.modifiedAt;
}

async function foundPricePlaces(files: AddonFiles): Promise<FoundPlace[]> {
  const found: FoundPlace[] = [];
  for (const place of PRICE_PLACES) {
    const modifiedAt = await files.modifiedAt(place.addonName, place.fileName);
    if (modifiedAt !== null) {
      found.push({ place: place, modifiedAt: modifiedAt });
    }
  }
  return found.sort(newestFirst);
}

function readPlace(files: AddonFiles, place: FilePlace): Promise<FileContents | null> {
  return files.read(place.addonName, place.fileName);
}

async function newestPriceSets(files: AddonFiles, found: FoundPlace[]): Promise<TsmPriceSet[] | null> {
  let newest: TsmPriceSet[] | null = null;
  for (const candidate of found) {
    const file = await readPlace(files, candidate.place);
    if (file === null) {
      continue;
    }
    const sets = parseTsmAppData(file.text);
    if (localScopes(sets).length > 0) {
      return sets;
    }
    newest = newest || sets;
  }
  return newest;
}

async function readPrices(files: AddonFiles, scope: PriceScope, known: AuctionPrices | null): Promise<AuctionPrices | null> {
  const found = await foundPricePlaces(files);
  if (found.length === 0) {
    return null;
  }
  const modifiedAt = found[0].modifiedAt;
  if (known !== null && known.modifiedAt === modifiedAt) {
    return known;
  }
  const sets = await newestPriceSets(files, found);
  if (sets === null) {
    return null;
  }
  return Object.assign(pricesFor(sets, scope), { modifiedAt: modifiedAt });
}

async function readDisenchants(files: AddonFiles, known: DisenchantTable | null): Promise<DisenchantTable | null> {
  const modifiedAt = await files.modifiedAt(DISENCHANT_PLACE.addonName, DISENCHANT_PLACE.fileName);
  if (known !== null && known.modifiedAt === modifiedAt) {
    return known;
  }
  const table = await readPlace(files, DISENCHANT_PLACE);
  if (table === null) {
    return null;
  }
  const excluded = await readPlace(files, NON_DISENCHANTABLE_PLACE);
  return Object.assign(parseDisenchantTable(table.text, excluded?.text || ""), { modifiedAt: table.modifiedAt });
}

export const TSM_PRICE_SOURCE: PriceSource = { readPrices: readPrices, readDisenchants: readDisenchants };
