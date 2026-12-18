import { folderPriceScope } from "../folder-data.ts";
import { shortDateTime } from "../dates.ts";
import { state } from "../state.ts";
import type { IconName } from "./icons.ts";

const QUESTIE_DB_URL = "https://www.curseforge.com/wow/addons/questiedb";
const TRADE_SKILL_MASTER_URL = "https://tradeskillmaster.com/";
const QUESTIE_MISSING_PARTS = ", so drops, vendors and some quest rewards are missing. ";

export interface MissingDataNotice {
  key: string;
  className: string;
  icon: IconName;
  title: string;
  text: string;
  linkLabel: string;
  linkUrl: string;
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

function questieNotice(): MissingDataNotice {
  let title = "QuestieDB isn't installed";
  let linkLabel = "Get QuestieDB";
  if (state.folderErrors.questie !== undefined) {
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
    after: ", then press Refresh."
  };
}

function priceNotice(key: string, title: string, text: string): MissingDataNotice {
  return { key: key, className: "data-notice", icon: "auction", title: title, text: text, linkLabel: "", linkUrl: "", after: "" };
}

function noPricesNotice(): MissingDataNotice {
  if (state.folderErrors.tsm !== undefined) {
    return priceNotice("prices", "Auction house prices couldn't be read.", " Let the TSM desktop app sync again, then press Refresh.");
  }
  return {
    key: "prices",
    className: "data-notice",
    icon: "auction",
    title: "No auction house prices.",
    text: " Install ",
    linkLabel: "TradeSkillMaster",
    linkUrl: TRADE_SKILL_MASTER_URL,
    after: " and its desktop app, then press Refresh."
  };
}

function auctionHouseName(): string {
  const scope = folderPriceScope();
  if (scope.ruleset === "" || scope.faction === "") {
    return "your auction house";
  }
  return "the " + scope.ruleset + " " + scope.faction + " auction house";
}

function priceScopeNotice(): MissingDataNotice {
  return priceNotice("price-scope", "No prices for " + auctionHouseName() + " yet.", " Add it in the TSM desktop app and let it sync, then press Refresh.");
}

export function missingDataNotices(): MissingDataNotice[] {
  if (!state.wowFolderConnected) {
    return [];
  }
  const notices: MissingDataNotice[] = [];
  if (state.questie === null) {
    notices.push(questieNotice());
  }
  if (state.tsm === null) {
    notices.push(noPricesNotice());
  } else if (state.tsm.scope === null) {
    notices.push(priceScopeNotice());
  }
  return notices;
}

function noticeText(notice: MissingDataNotice): string {
  return notice.title + notice.text + notice.linkLabel + notice.after;
}

export interface DataStatusView {
  text: string;
  title: string;
  isProblem: boolean;
}

export function dataStatusView(): DataStatusView {
  if (!state.wowFolderConnected) {
    return { text: "Connect your WoW folder for prices, vendor info and your characters' materials.", title: "", isProblem: true };
  }
  const notices = missingDataNotices().map(noticeText).join(" ");
  if (state.tsm === null || state.tsm.scope === null) {
    return { text: notices, title: "", isProblem: true };
  }
  return { text: "Prices from " + shortDateTime(state.tsm.downloadedAt), title: notices, isProblem: false };
}
