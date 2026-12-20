import "../legacy.ts";

export interface TooltipLine {
  className: string;
  text: string;
  iconUrl?: string;
  name?: string;
  nameClass?: string;
}

export interface Tooltip {
  title: string;
  titleClass: string;
  subtitle: string;
  lines: TooltipLine[];
}

export function statLabel(statKey: string): string {
  const label = window.GAME_RULES.statLabels[statKey];
  if (label) {
    return label;
  }
  const words = statKey.toLowerCase().split("_").join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
