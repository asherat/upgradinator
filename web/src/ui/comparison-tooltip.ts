import type { Tooltip, TooltipLine } from "./tooltip.ts";

interface TooltipLineView {
  key: number;
  classes: string;
  text: string;
  iconUrl: string;
  name: string;
  nameClass: string;
}

interface ComparisonTooltipView {
  classes: string;
  titleClasses: string;
  lines: TooltipLineView[];
}

function lineView(line: TooltipLine, index: number): TooltipLineView {
  return { key: index, classes: "tooltip-line " + line.className, text: line.text, iconUrl: line.iconUrl || "", name: line.name || "", nameClass: line.nameClass || "" };
}

export function comparisonTooltipView(tooltip: Tooltip, extraClass: string): ComparisonTooltipView {
  return {
    classes: ("tooltip " + extraClass).trim(),
    titleClasses: "tooltip-title " + tooltip.titleClass,
    lines: tooltip.lines.map(lineView)
  };
}
