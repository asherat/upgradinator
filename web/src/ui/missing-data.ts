import { state } from "../state.ts";
import type { IconName } from "./icons.ts";

const QUESTIE_DB_URL = "https://www.curseforge.com/wow/addons/questiedb";
const TRADE_SKILL_MASTER_URL = "https://tradeskillmaster.com/";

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
    text: " Until you allow it, quest rewards, drops, vendors and prices are missing. ",
    linkLabel: "",
    linkUrl: "",
    after: ""
  };
}

function questieNotice(): MissingDataNotice {
  return {
    key: "questie",
    className: "data-notice data-notice-warning",
    icon: "warning",
    title: "QuestieDB isn't installed",
    text: ", so drops, vendors and quest rewards can't be suggested: you only see crafted and auction house items. ",
    linkLabel: "Get QuestieDB",
    linkUrl: QUESTIE_DB_URL,
    after: ", then press Refresh."
  };
}

function pricesNotice(): MissingDataNotice {
  return {
    key: "prices",
    className: "data-notice",
    icon: "auction",
    title: "No auction house prices. ",
    text: "",
    linkLabel: "TradeSkillMaster",
    linkUrl: TRADE_SKILL_MASTER_URL,
    after: " and its desktop app add auction house prices and upgrades."
  };
}

function priceScopeNotice(): MissingDataNotice {
  return {
    key: "price-scope",
    className: "data-notice",
    icon: "auction",
    title: "No prices for your auction house.",
    text: " Add it in the TSM desktop app, then press Refresh.",
    linkLabel: "",
    linkUrl: "",
    after: ""
  };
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
    notices.push(pricesNotice());
  } else if (state.tsm.scope === null) {
    notices.push(priceScopeNotice());
  }
  return notices;
}
