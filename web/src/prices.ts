import type { QuestieDetails } from "./questie.ts";
import type { TsmPrices } from "./tsm.ts";
import type { Item, ItemSource } from "./types.ts";

const BARTERING_DISCOUNT_PER_RANK = 0.05;
const VENDOR_PREFERENCE_MARGIN = 0.15;
const NUMBERED_ICON_PREFIX = "unknown_";
const ICON_HOST = "https://render.worldofwarcraft.com/forever-eu/icons/56/";

export const WOWHEAD_URL = "https://www.wowhead.com/forever/";

export interface PriceInfo {
  buyNow: number;
  listed: number;
  usual: number;
}

interface IconSource {
  iconUrl?: string | null;
  iconName?: string;
  icon?: number | null;
}

export function qualityClass(quality: string | undefined): string {
  return "quality-" + String(quality || "COMMON").toLowerCase();
}

function blizzardIconUrl(name: string | number): string {
  return ICON_HOST + name + ".jpg";
}

export function specIconUrl(specKey: string): string {
  const spec = window.GAME_RULES.specs[specKey];
  if (!spec || !spec.icon) {
    return "";
  }
  return blizzardIconUrl(spec.icon);
}

export function classIconUrl(classKey: string): string {
  if (classKey === "") {
    return "";
  }
  return blizzardIconUrl("classicon_" + classKey.toLowerCase());
}

function blizzardIconName(iconName: string): string {
  if (iconName.startsWith(NUMBERED_ICON_PREFIX)) {
    return iconName.slice(NUMBERED_ICON_PREFIX.length);
  }
  return iconName;
}

export function unknownIconUrl(): string {
  return blizzardIconUrl(window.GAME_RULES.unknownIconId);
}

export function iconUrlForItem(item: IconSource): string {
  if (item.iconUrl) {
    return item.iconUrl;
  }
  if (item.iconName) {
    return blizzardIconUrl(blizzardIconName(item.iconName));
  }
  if (item.icon) {
    return blizzardIconUrl(item.icon);
  }
  return unknownIconUrl();
}

export function wowheadUrl(item: Pick<Item, "id" | "suffix">): string {
  if (item.suffix) {
    return WOWHEAD_URL + "item=" + item.id + "?bonus=" + item.suffix.bonusId;
  }
  return WOWHEAD_URL + "item=" + item.id;
}

export function moneyWhenShort(cost: number, money: number | null | undefined): number | null {
  if (typeof money === "number" && cost > money) {
    return money;
  }
  return null;
}

export function isListed(tsm: TsmPrices | null, itemId: number): boolean {
  const price = priceFor(tsm, itemId);
  return price !== null && price.listed > 0;
}

export function priceFor(tsm: TsmPrices | null, itemId: number): PriceInfo | null {
  if (tsm === null) {
    return null;
  }
  const price = tsm.prices[itemId];
  if (!price) {
    return null;
  }
  const usual = price.marketValue || price.marketValueRecent || 0;
  let buyNow = 0;
  let listed = 0;
  if (price.minBuyout && price.numAuctions) {
    buyNow = price.minBuyout;
    listed = price.numAuctions;
  }
  if (!usual && !buyNow) {
    return null;
  }
  return { buyNow: buyNow, listed: listed, usual: usual };
}

export function unitCost(tsm: TsmPrices | null, itemId: number): number | null {
  const price = priceFor(tsm, itemId);
  if (price === null) {
    return null;
  }
  if (price.buyNow) {
    return price.buyNow;
  }
  return price.usual;
}

const BLACK_MARKET = /Black Market/i;

function isBlackMarketVendor(source: { [field: string]: unknown }): boolean {
  return typeof source.title === "string" && BLACK_MARKET.test(source.title);
}

function isFavorVendor(source: { [field: string]: unknown }): boolean {
  return window.GAME_RULES.favorVendorIds.indexOf(Number(source.npcId)) !== -1;
}

export function isGoldVendor(source: { [field: string]: unknown }): boolean {
  return !isBlackMarketVendor(source) && !isFavorVendor(source);
}

export function factionLetterOf(factionType: string): string {
  if (factionType === "ALLIANCE") {
    return "A";
  }
  return "H";
}

export function isVendorSourceFor(source: ItemSource, factionLetter: string): boolean {
  const friendlyTo = source.friendlyTo as string | undefined;
  return source.type === "vendor" && (!friendlyTo || friendlyTo.indexOf(factionLetter) !== -1);
}

export function isVendorSoldFor(questie: QuestieDetails | null, itemId: number, factionLetter: string): boolean {
  if (questie === null || !questie.items[itemId]) {
    return false;
  }
  for (const source of questie.items[itemId].sources) {
    if (isVendorSourceFor(source, factionLetter) && isGoldVendor(source)) {
      return true;
    }
  }
  return false;
}

export function hasLimitedVendorStock(itemId: number, factionLetter: string): boolean {
  const limits = window.FOREVER_VENDOR_LIMITS[itemId];
  return limits !== undefined && limits[factionLetter] !== undefined;
}

export function isVendorSoldInBulk(questie: QuestieDetails | null, itemId: number, factionLetter: string): boolean {
  return isVendorSoldFor(questie, itemId, factionLetter) && !hasLimitedVendorStock(itemId, factionLetter);
}

export function vendorDiscountRate(barteringRank: number): number {
  return (Number(barteringRank) || 0) * BARTERING_DISCOUNT_PER_RANK;
}

export function discountedVendorPrice(price: number, barteringRank: number): number {
  return price * (1 - vendorDiscountRate(barteringRank));
}

export function isAuctionPreferred(vendorPrice: number, auctionPrice: number): boolean {
  return auctionPrice < vendorPrice * (1 - VENDOR_PREFERENCE_MARGIN);
}

export function preferredOffer<Offer extends { price: number }>(vendorOffer: Offer | null, auctionOffer: Offer | null): Offer | null {
  if (vendorOffer === null) {
    return auctionOffer;
  }
  if (auctionOffer === null || !isAuctionPreferred(vendorOffer.price, auctionOffer.price)) {
    return vendorOffer;
  }
  return auctionOffer;
}

export const COPPER_PER_SILVER = 100;
export const COPPER_PER_GOLD = 10000;
const GOLD_ONLY_FROM = 10 * COPPER_PER_GOLD;

export function roundedMoney(copper: number): number {
  const amount = Math.abs(Math.round(copper));
  let rounded = amount;
  if (amount >= GOLD_ONLY_FROM) {
    rounded = Math.round(amount / COPPER_PER_GOLD) * COPPER_PER_GOLD;
  } else if (amount >= COPPER_PER_GOLD) {
    rounded = Math.round(amount / COPPER_PER_SILVER) * COPPER_PER_SILVER;
  }
  if (copper < 0) {
    return -rounded;
  }
  return rounded;
}

export function formatMoney(copper: number): string {
  const gold = Math.floor(copper / COPPER_PER_GOLD);
  const silver = Math.floor((copper % COPPER_PER_GOLD) / COPPER_PER_SILVER);
  const copperLeft = copper % COPPER_PER_SILVER;
  const parts: string[] = [];
  if (gold > 0) {
    parts.push(gold + "g");
  }
  if (silver > 0) {
    parts.push(silver + "s");
  }
  if (copperLeft > 0 || parts.length === 0) {
    parts.push(copperLeft + "c");
  }
  return parts.join(" ");
}
