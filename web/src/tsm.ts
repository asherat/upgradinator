
type TsmPriceRow = Record<string, number>;

interface TsmPriceSet {
  setName: string;
  scope: string;
  downloadTime: number;
  rows: Record<string, TsmPriceRow>;
}

export interface TsmPrices {
  prices: Record<string, TsmPriceRow>;
  scope: string | null;
  readFor?: { ruleset: string; faction: string };
  downloadedAt: number;
  saleRates?: Record<string, number>;
  soldPerDay?: Record<string, number>;
  salePrices?: Record<string, number>;
  modifiedAt?: number;
}

interface DisenchantSource {
  kind: string;
  quality: number;
  minItemLevel: number;
  maxItemLevel: number;
  amount: number;
}

interface DisenchantMaterial {
  itemId: number;
  sources: DisenchantSource[];
}

export interface DisenchantTable {
  materials: DisenchantMaterial[];
  excluded: number[];
  modifiedAt?: number;
}

const LINE_PATTERN = /LoadData\("([A-Z_]+)","([^"]+)",\[\[return (.*)\]\]\)/;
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

function mergePrices(sets: TsmPriceSet[], localScope: string | null): TsmPrices {
  const prices: Record<string, TsmPriceRow> = {};
  let newestDownload = 0;
  for (const set of sets) {
    if (LOCAL_SETS.indexOf(set.setName) === -1 || set.scope !== localScope) {
      continue;
    }
    newestDownload = Math.max(newestDownload, set.downloadTime);
    for (const itemId of Object.keys(set.rows)) {
      prices[itemId] = Object.assign(prices[itemId] || {}, set.rows[itemId]);
    }
  }
  return { prices: prices, scope: localScope, downloadedAt: newestDownload, saleRates: regionSaleField(sets, SALE_RATE_FIELD, 1, SALE_RATE_SCALE), soldPerDay: regionSaleField(sets, SOLD_PER_DAY_FIELD, Infinity, SALE_RATE_SCALE), salePrices: regionSaleField(sets, SALE_PRICE_FIELD, Infinity, 1) };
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

function parseDisenchantTable(disenchantText: string, nonDisenchantableText: string): DisenchantTable {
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

function readTsmPrices(text: string, rulesetName: string, factionName: string): TsmPrices {
  const sets = parseTsmAppData(text);
  const prices = mergePrices(sets, scopeForCharacter(sets, rulesetName, factionName));
  prices.readFor = { ruleset: rulesetName, faction: factionName };
  return prices;
}

export const TSM = {
  addonName: "TradeSkillMaster_AppHelper",
  fileName: "AppData.lua",
  mainAddonName: "TradeSkillMaster",
  disenchantFile: "LibTSMData/Destroy/Disenchant.lua",
  nonDisenchantableFile: "LibTSMData/Item/NonDisenchantable.lua",
  readPrices: readTsmPrices,
  readDisenchanting: parseDisenchantTable
};
