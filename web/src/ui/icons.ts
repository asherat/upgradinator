import type { SourceType } from "../types.ts";

export type IconName = "auction" | "vendor" | "owned" | "craft" | "quest" | "drop" | "object" | "world" | "check" | "plus" | "remove" | "quicker" | "onTheWay" | "notInterested" | "show" | "skip" | "tooExpensive" | "locked" | "search" | "warning";

export const ICON_PATHS: Record<IconName, string> = {
  auction: "M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zm-8 3v4c0 1.7 3.6 3 8 3s8-1.3 8-3V6m-16 4v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4m-16 4v4c0 1.7 3.6 3 8 3s8-1.3 8-3v-4",
  vendor: "M3 9l2-5h14l2 5M3 9h18M3 9v1a3 3 0 0 0 6 0V9m0 1a3 3 0 0 0 6 0V9m0 1a3 3 0 0 0 6 0V9M5 13v7h14v-7M10 20v-4h4v4",
  owned: "M5 7h14l-1.2 12.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 7zm4 0V6a3 3 0 0 1 6 0v1",
  craft: "M14.5 4.5l5 5-2 2-1.5-1.5-8.5 8.5a1.8 1.8 0 0 1-2.5-2.5L13.5 7.5 12 6l2.5-1.5z",
  quest: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM12 7.5v6M12 16.5h.01",
  drop: "M12 3c-4.4 0-7.5 3-7.5 7 0 2.4 1.1 4 2.5 5v3h10v-3c1.4-1 2.5-2.6 2.5-5 0-4-3.1-7-7.5-7zM9 11h.01M15 11h.01M10.5 18v3M13.5 18v3",
  object: "M4 9h16v10H4zM4 9l2-4h12l2 4M10 13h4",
  world: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9c-2.5-2.5-3.5-5.5-3.5-9s1-6.5 3.5-9z",
  check: "M5 12.5l4.5 4.5L19 7.5",
  plus: "M12 5v14M5 12h14",
  remove: "M6 6l12 12M18 6L6 18",
  quicker: "M13 3L5 14h6l-1 7 8-11h-6l1-7z",
  onTheWay: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM15.5 8.5l-2 5-5 2 2-5z",
  notInterested: "M3 12s3.5-6 9-6c1.6 0 3 .5 4.2 1.2M21 12s-3.5 6-9 6c-1.6 0-3-.5-4.2-1.2M9.9 9.9a3 3 0 0 0 4.2 4.2M4 4l16 16",
  show: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z",
  skip: "M6 6v12l9-6zM18 6v12",
  tooExpensive: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.5 9.5c.4-.9 1.3-1.5 2.5-1.5 1.4 0 2.5.8 2.5 2M14.5 14.5c-.4.9-1.3 1.5-2.5 1.5M5.6 5.6l12.8 12.8",
  locked: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  search: "M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13zM15.5 15.5L20 20",
  warning: "M12 4l9 16H3zM12 10v4.5M12 17.5h.01"
};

const SOURCE_ICONS: Record<SourceType, IconName> = {
  quest: "quest",
  craft: "craft",
  drop: "drop",
  "more-drops": "drop",
  "world-drop": "world",
  object: "object",
  vendor: "vendor",
  owned: "owned"
};

export function sourceIcon(type: SourceType): IconName {
  return SOURCE_ICONS[type];
}
