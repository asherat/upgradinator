import { folderPriceScope, sourceStatus } from "../folder-data.ts";
import type { SourceStatus } from "../folder-data.ts";
import { shortDateTime } from "../dates.ts";
import { listedCharacters, state } from "../state.ts";
import type { IconName } from "./icons.ts";

export const QUESTIE_DB_URL = "https://www.curseforge.com/wow/addons/questiedb";
const STALE_PRICES_AFTER_MILLISECONDS = 3 * 24 * 60 * 60 * 1000;
const TRADE_SKILL_MASTER_URL = "https://tradeskillmaster.com/";
export const EMPTY_PRICE_FILE_ADVICE = "Check that your auction house is in the TSM desktop app and restart the app";
const QUESTIE_MISSING_PARTS = ", so drops, vendors and some quest rewards are missing. ";

export interface MissingDataNotice {
  key: string;
  className: string;
  icon: IconName;
  title: string;
  text: string;
  linkLabel: string;
  linkUrl: string;
  linkTarget?: string;
  after: string;
}

export function folderPermissionNotice(): MissingDataNotice | null {
  if (!state.folderNeedsPermission) {
    return null;
  }
  return {
    key: "folder-permission",
    className: "data-notice data-notice-warning",
    icon: "warning",
    title: "Chrome asks again before reading your WoW folder.",
    text: " Until you allow it, drops, vendors, prices and some quest rewards are missing. ",
    linkLabel: "",
    linkUrl: "",
    after: ""
  };
}

function questieNotice(status: SourceStatus): MissingDataNotice | null {
  if (status === "found") {
    return null;
  }
  let title = "QuestieDB isn't installed";
  let linkLabel = "Get QuestieDB";
  if (status === "unreadable") {
    title = "QuestieDB couldn't be read";
    linkLabel = "Update QuestieDB";
  }
  return {
    key: "questie",
    className: "data-notice data-notice-warning",
    icon: "warning",
    title: title,
    text: QUESTIE_MISSING_PARTS,
    linkLabel: linkLabel,
    linkUrl: QUESTIE_DB_URL,
    linkTarget: "_blank",
    after: ", then press Refresh."
  };
}

function priceNotice(key: string, title: string, text: string): MissingDataNotice {
  return { key: key, className: "data-notice", icon: "auction", title: title, text: text, linkLabel: "", linkUrl: "", after: "" };
}

function noPricesNotice(): MissingDataNotice {
  return {
    key: "prices",
    className: "data-notice",
    icon: "auction",
    title: "No auction house prices.",
    text: " Install ",
    linkLabel: "TradeSkillMaster",
    linkUrl: TRADE_SKILL_MASTER_URL,
    linkTarget: "_blank",
    after: " and its desktop app, then press Refresh."
  };
}

export function auctionHouseName(): string {
  if (!hasPriceScope()) {
    return "your auction house";
  }
  const scope = folderPriceScope();
  return "the " + scope.ruleset + " " + scope.faction + " auction house";
}

function hasPriceScope(): boolean {
  const scope = folderPriceScope();
  return scope.ruleset !== "" && scope.faction !== "";
}

function noPricesHereNotice(status: SourceStatus): MissingDataNotice | null {
  if (!hasPriceScope()) {
    return null;
  }
  if (status === "empty") {
    return priceNotice("price-file", "TSM's price file is empty.", " " + EMPTY_PRICE_FILE_ADVICE + ", then press Refresh.");
  }
  return priceNotice("price-scope", "No prices for " + auctionHouseName() + " yet.", " Add it in the TSM desktop app and let it sync, then press Refresh.");
}

function pricesNotice(status: SourceStatus): MissingDataNotice | null {
  if (status === "unreadable") {
    return priceNotice("prices", "Auction house prices couldn't be read.", " Let the TSM desktop app sync again, then press Refresh.");
  }
  if (status === "missing") {
    return noPricesNotice();
  }
  if (status === "empty" || status === "no-scope") {
    return noPricesHereNotice(status);
  }
  return null;
}

function isNotice(notice: MissingDataNotice | null): notice is MissingDataNotice {
  return notice !== null;
}

export function missingDataNotices(): MissingDataNotice[] {
  if (!state.wowFolderConnected || !state.folderRead) {
    return [];
  }
  return [questieNotice(sourceStatus("questie")), pricesNotice(sourceStatus("tsm"))].filter(isNotice);
}

export function isAwaitingFirstRead(): boolean {
  return state.wowFolderConnected && !state.folderRead;
}

export function canPricePlans(): boolean {
  return sourceStatus("tsm") === "found" && !isAwaitingFirstRead();
}

function noCharacterNotice(): MissingDataNotice | null {
  if (listedCharacters().length > 0 || isAwaitingFirstRead()) {
    return null;
  }
  return {
    key: "no-character",
    className: "data-notice data-notice-warning",
    icon: "warning",
    title: "No character yet.",
    text: " Set up on the ",
    linkLabel: "Gear page",
    linkUrl: "index.html",
    after: " first."
  };
}

export function toolPageNotices(): MissingDataNotice[] {
  const noCharacter = noCharacterNotice();
  if (noCharacter !== null) {
    return [noCharacter];
  }
  return missingDataNotices();
}

export interface DataStatusView {
  text: string;
  isChip: boolean;
  isStale: boolean;
}

export function dataStatusView(now: number): DataStatusView {
  if (state.folderNeedsPermission) {
    return { text: "", isChip: false, isStale: false };
  }
  if (!state.wowFolderConnected) {
    return { text: "Connect your WoW folder for prices, vendor info and your characters' materials.", isChip: false, isStale: false };
  }
  if (sourceStatus("tsm") === "found" && state.tsm !== null) {
    return { text: "Prices from " + shortDateTime(state.tsm.downloadedAt), isChip: true, isStale: now - state.tsm.downloadedAt > STALE_PRICES_AFTER_MILLISECONDS };
  }
  return { text: "", isChip: false, isStale: false };
}
