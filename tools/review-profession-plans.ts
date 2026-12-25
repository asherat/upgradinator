import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Character, SavedGuide } from "../web/src/types.ts";
import type { ChecklistGroup, ChecklistItem, ChecklistLine, SkipNote } from "../web/src/ui/profession-checklist.ts";
import type { MaterialTreeRow, StepRow } from "../web/src/ui/profession-step-rows.ts";
import type { MaterialChoice } from "../web/src/ui/material-choice.ts";
import type { VendorTip } from "../web/src/profession-stages.ts";
import type { RecipeSourceView } from "../web/src/ui/recipe-sources.ts";

interface ReviewContext {
  plan: string;
  stage: string;
}

const DATA_SCRIPTS = ["zones.js", "npc-zones.js", "recipes.js", "crafting-items.js", "item-scan.js", "later-items.js", "stack-sizes.js", "training-costs.js", "vendor-stock.js", "recipe-levels.js", "tools.js", "craft-products.js", "vendor-reputations.js", "reputations.js"];
const CRAFTING = ["Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Leatherworking", "Tailoring", "Cooking", "First Aid"];
const LAST_SKILL = 300;
const PLAN_PATHS = ["easy", "profit"] as const;

const wowFolder = process.argv[2];
const outputFile = process.argv[3] || path.join(os.tmpdir(), "upgradinator-plan-review.txt");
if (!wowFolder) {
  console.error("Usage: node tools/review-profession-plans.ts \"<WoW folder>\" [output file]");
  process.exit(1);
}

await import("../tests/helpers/globals.ts");
const { readFromLocalFolder, runDataScripts } = await import("./local-wow-folder.ts");
runDataScripts(DATA_SCRIPTS);
const { useFolderScope, readWowFolder } = await import("../web/src/folder-data.ts");
const { currentPriceScope } = await import("../web/src/ui/price-scope.ts");
const page = await import("../web/src/ui/profession-page.ts");
const rows = await import("../web/src/ui/profession-stage-rows.ts");
const { skillRankAt, stepName } = await import("../web/src/profession-recipes.ts");
const { craftingAndPatternItemIds, craftingItem } = await import("../web/src/crafting-plan.ts");
const { loadState, state } = await import("../web/src/state.ts");
const { formatMoney } = await import("../web/src/prices.ts");

readFromLocalFolder(wowFolder);
useFolderScope({
  currentPriceScope: currentPriceScope,
  questieItemIds: craftingAndPatternItemIds,
  questieQuestIds: function noQuests() { return []; }
});
loadState();
await readWowFolder(false);

const lines: string[] = [];
const problems: string[] = [];

function say(text: string): void {
  lines.push(text);
}

function money(copper: number): string {
  const rounded = Math.round(copper);
  if (rounded < 0) {
    return "-" + formatMoney(-rounded);
  }
  return formatMoney(rounded);
}

function itemName(itemId: number): string {
  return craftingItem(itemId).name;
}

function report(context: ReviewContext, text: string): void {
  problems.push(context.plan + " | " + context.stage + " | " + text);
}

function maskedOutsideParentheses(part: string): string {
  if (part.startsWith("(")) {
    return part;
  }
  return part.replace(/\d+/g, "#");
}

function masked(clause: string): string {
  return clause.trim().split(/(\([^)]*\))/).map(maskedOutsideParentheses).join("");
}

function checkText(context: ReviewContext, text: string): void {
  if (typeof text !== "string" || text === "") {
    return;
  }
  if (/undefined|NaN|null|\[object/.test(text)) {
    report(context, "bad value: " + text);
  }
  const shapes = text.split(/\. |, (?=[A-Z0-9])/).filter(Boolean).map(masked);
  if (new Set(shapes).size !== shapes.length) {
    report(context, "repeated: " + text);
  }
}

function itemsText(items: ChecklistItem[]): string {
  return items.map(function itemText(item) {
    let text = item.quantity + " " + itemName(item.itemId);
    if (item.detail) {
      text += " (" + item.detail + ")";
    }
    return text;
  }).join("; ");
}

function skipNoteText(note: SkipNote | null): string {
  if (!note) {
    return "";
  }
  let text = " — Skip this pattern: " + note.text;
  if (note.copper !== null) {
    text += money(note.copper);
  }
  return text + note.after;
}

function lineText(line: ChecklistLine): string {
  let text = "[ ] ";
  if (line.done) {
    text = "[x] ";
  }
  if (line.person) {
    text += line.labelStart + line.person + line.labelEnd;
  } else {
    text += line.label;
  }
  if (line.pattern) {
    text += " " + line.pattern.name + " " + line.pattern.where + skipNoteText(line.pattern.skipNote);
  }
  if (line.items.length) {
    text += " " + itemsText(line.items);
  }
  if (line.note) {
    text += " — " + line.note;
  }
  if (line.hasCost && line.hasPrice) {
    text += " = " + money(line.cost);
  } else if (line.hasCost) {
    text += " = no price";
  }
  return text;
}

function optionText(option: MaterialChoice): string {
  let text = option.label + money(option.copper);
  if (option.pressed) {
    text += "*";
  }
  return text;
}

function sayTree(rowsOfTree: MaterialTreeRow[], depth: number, context: ReviewContext): void {
  const keys = rowsOfTree.map(function keyOf(row) { return row.itemId + ":" + row.fixedSource; });
  for (let index = 0; index < keys.length; index += 1) {
    if (keys.indexOf(keys[index]) !== index) {
      report(context, "material tree lists " + itemName(rowsOfTree[index].itemId) + " twice");
    }
  }
  for (const row of rowsOfTree) {
    let text = "        " + "  ".repeat(depth) + row.count + " " + itemName(row.itemId) + " " + [row.status, row.fixedSource].filter(Boolean).join(" ");
    if (row.options.length) {
      text += " [" + row.options.map(optionText).join(" | ") + "]";
    }
    say(text);
    checkText(context, row.status);
    sayTree(row.children, depth + 1, context);
  }
}

function vendorTipText(tip: VendorTip): string {
  if (tip.buy) {
    return "buy " + itemName(tip.itemId) + " " + money(tip.price);
  }
  return "avoid " + itemName(tip.itemId);
}

function sayGroup(group: ChecklistGroup, context: ReviewContext): void {
  let heading = "    " + group.number + ". " + [group.name, group.place].filter(Boolean).join(" ");
  if (group.subtitle) {
    heading += " — " + group.subtitle;
  }
  say(heading);
  const texts = group.lines.map(lineText);
  texts.forEach(function sayLine(text, index) {
    if (texts.indexOf(text) !== index) {
      report(context, "line twice: " + text);
    }
    say("       " + text);
    checkText(context, group.lines[index].note);
  });
  if (group.bags.length) {
    say("       bags: " + itemsText(group.bags));
  }
  if (group.vendorTips.length) {
    say("       if a vendor has them: " + group.vendorTips.map(vendorTipText).join("; "));
  }
}

function stepLabel(row: StepRow): string {
  if (row.step.itemId === null) {
    return stepName(row.step.recipeId, null);
  }
  return itemName(row.step.itemId);
}

function sourceText(source: RecipeSourceView | null): string {
  if (source === null) {
    return "";
  }
  const lines = source.lines.map(function lineText(line) {
    return line.prefix + line.npcName + line.suffix;
  });
  return [source.text].concat(lines).filter(Boolean).join("; ");
}

function sayStep(row: StepRow, context: ReviewContext): void {
  for (const learn of row.learn) {
    say("    Learn " + [itemsText(learn.items), learn.names].filter(Boolean).join(" ") + " | " + learn.range + " " + learn.learnable + " = " + money(learn.cost) + " | " + sourceText(learn.source));
    checkText(context, learn.learnable);
  }
  for (const prep of row.prep) {
    say("    prep " + prep.range + " " + prep.crafts + " " + itemName(prep.itemId) + " — " + prep.keep);
    checkText(context, prep.keep);
    sayTree(prep.materialTree, 0, context);
  }
  for (const first of row.firstCrafts) {
    say("    " + lineText(first.line));
    sayTree(first.materialTree, 0, context);
  }
  let text = "    " + row.from + " → " + row.step.to + "  " + row.craftsText + optionalText(" · ", row.firstBatch) + " " + stepLabel(row) + "  cost " + money(row.step.cost);
  if (row.moneyBack) {
    text += " | " + row.moneyBack.label + " " + money(row.moneyBack.total) + " | net " + money(row.moneyBack.net);
    checkText(context, row.moneyBack.detail);
  }
  say(text);
  for (const note of [row.keep, row.uses, row.cooldown, row.craftsHint]) {
    if (note) {
      say("        note: " + note);
      checkText(context, note);
    }
  }
  sayTree(row.materialTree, 0, context);
}

function optionalText(prefix: string, text: string): string {
  if (text) {
    return prefix + text;
  }
  return "";
}

function sayPlan(label: string, character: Character, saved: SavedGuide, skill: number): void {
  const stages = rows.stageRows(saved, skill, character);
  const summary = rows.guideSummary(saved, stages);
  say("");
  say("=== " + label + ": " + summary.title + " — " + summary.made + " — total " + money(summary.total) + ", back " + money(summary.moneyBack) + ", needs sales " + money(summary.salesBack) + optionalText(" — ", summary.stuck));
  for (const stage of stages) {
    const context = { plan: label + " " + saved.guide.profession, stage: stage.title };
    say("  --- " + stage.title + " | cost " + money(stage.cost) + " · back " + money(stage.moneyBack) + " · running " + money(stage.runningTotal) + optionalText(" | ", stage.training));
    for (const requirement of stage.requirements) {
      let text = "    need: " + requirement.text;
      if (requirement.met) {
        text += " (met)";
      }
      say(text);
      checkText(context, requirement.text);
    }
    for (const group of stage.groups) {
      sayGroup(group, context);
    }
    for (const row of stage.steps) {
      sayStep(row, context);
    }
  }
}

let planCount = 0;
let slowest = { seconds: 0, label: "" };
for (const character of state.settings.characters) {
  const snapshot = state.snapshots[character.slug];
  if (!snapshot) {
    continue;
  }
  state.settings.selectedCharacterSlug = character.slug;
  for (const profession of snapshot.professions) {
    const skill = profession.skillPoints || 0;
    if (CRAFTING.indexOf(profession.name) === -1 || skill >= LAST_SKILL) {
      continue;
    }
    const nextRank = skillRankAt(Math.max(1, skill)).to;
    const targets = [nextRank];
    if (nextRank !== LAST_SKILL) {
      targets.push(LAST_SKILL);
    }
    for (const target of targets) {
      for (const planPath of PLAN_PATHS) {
        page.chooseProfession(profession.name);
        page.guideForm.to = target;
        const started = performance.now();
        await page.makeGuide(page.planAsked(), planPath);
        const seconds = (performance.now() - started) / 1000;
        const label = character.displayName + " " + planPath + " to " + target;
        if (seconds > slowest.seconds) {
          slowest = { seconds: seconds, label: label + " " + profession.name };
        }
        const saved = page.savedGuide(character, profession.name, planPath);
        if (saved === null) {
          problems.push(label + " " + profession.name + " | no plan was made");
          continue;
        }
        sayPlan(label, character, saved, skill);
        planCount += 1;
      }
    }
  }
}

fs.writeFileSync(outputFile, lines.join("\n"));
console.log("Reviewed " + planCount + " plans, slowest " + slowest.seconds.toFixed(2) + " s (" + slowest.label + "). Page text: " + outputFile);
const unique = [...new Set(problems)];
console.log(unique.length + " problems");
for (const problem of unique) {
  console.log(problem);
}
if (unique.length > 0) {
  process.exitCode = 1;
}
