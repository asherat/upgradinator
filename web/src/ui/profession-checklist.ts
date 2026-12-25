import { craftingItem } from "../crafting-plan.ts";
import type { Holding } from "../crafting-plan.ts";
import { craftsPartsFirst, mailPostage, summedTally } from "../profession-tallies.ts";
import type { CharacterTally, CountedItem, CraftedItem, Postage } from "../profession-tallies.ts";
import type { VendorTip } from "../profession-stages.ts";
import type { SavedGuide } from "../types.ts";
import { wherePlaced } from "./inventory-text.ts";
import type { RecipeSourceView } from "./recipe-sources.ts";
import { planning, planningLabel } from "./planning.ts";

export interface MaterialRow {
  key: string;
  itemId: number;
  count: number;
  quantity: string;
  cost: number;
  hasPrice: boolean;
  fromVendor: boolean;
  bought: boolean;
  moreLater: boolean;
  buyer: string;
}

export interface SkipNote {
  text: string;
  copper: number | null;
  after: string;
}

export interface LessonRow {
  key: number;
  itemId: number;
  patternItemId: number;
  name: string;
  where: string;
  cost: number;
  hasCost: boolean;
  source: RecipeSourceView;
  skipNote: SkipNote | null;
  fromVendor: boolean;
  heldBy: Holding | null;
}

export interface ChecklistItem {
  key: string;
  itemId: number;
  quantity: string;
  detail: string;
}

type TickKind = "bought" | "task" | "made";

export interface ChecklistLine {
  key: string;
  tick: TickKind;
  done: boolean;
  label: string;
  labelStart: string;
  person: string;
  personClass: string;
  labelEnd: string;
  note: string;
  items: ChecklistItem[];
  hasCost: boolean;
  hasPrice: boolean;
  cost: number;
  postage: number;
  pattern: LessonRow | null;
}

export interface CharacterLook {
  icon: string;
  nameClass: string;
}

export interface ChecklistGroup {
  key: string;
  number: number;
  look: CharacterLook;
  name: string;
  place: string;
  subtitle: string;
  lines: ChecklistLine[];
  bags: ChecklistItem[];
  vendorTips: VendorTip[];
  isShop: boolean;
  folds: boolean;
}

export interface RequirementRow {
  key: string;
  text: string;
  met: boolean;
  mark: string;
  classes: string;
  source: RecipeSourceView | null;
  cost: number;
}

export interface StageRequirements {
  from: number;
  skill: number | null;
  training: string;
  trainingCost: number;
  trainers: RecipeSourceView | null;
  tools: { name: string; owned: boolean }[];
}

export interface AltPart {
  rankName: string;
  tally: CharacterTally;
  materials: MaterialRow[];
  vendorTips: VendorTip[];
}

export interface StageAlts {
  rankName: string;
  stepsDone: boolean;
  tallies: CharacterTally[];
  materials: MaterialRow[];
  vendorTips: VendorTip[];
}

export interface StageChecklist {
  rankName: string;
  ownName: string;
  ownTally: CharacterTally | undefined;
  altParts: AltPart[];
  materials: MaterialRow[];
  patterns: LessonRow[];
  vendorTips: VendorTip[];
  knownRecipeIds: number[];
  lookOf: (name: string) => CharacterLook;
  savedAt: (name: string) => number;
  firstNumber: number;
}

export function taskKey(rankName: string, parts: (string | number)[]): string {
  return rankName + ":" + parts.join(":");
}

const TASK_KEY_SEPARATOR = "\n";

function joinedTaskKey(keys: string[]): string {
  return Array.from(new Set(keys)).join(TASK_KEY_SEPARATOR);
}

export function taskKeysOf(key: string): string[] {
  return key.split(TASK_KEY_SEPARATOR);
}

export function isTaskDone(saved: SavedGuide, key: string, savedAt: number = 0): boolean {
  const done = saved.doneTasks || [];
  const tickedAt = saved.doneTasksAt || {};
  return taskKeysOf(key).every(function isTicked(part) {
    return done.indexOf(part) !== -1 && (tickedAt[part] === undefined || tickedAt[part] > savedAt);
  });
}

function newestSaveOf(checklist: StageChecklist, name: string): number {
  return Math.max(checklist.savedAt(name), checklist.savedAt(checklist.ownName));
}

function partsText(parts: Record<string, number>, total: number): string {
  const texts: string[] = [];
  const places: Record<string, number> = {};
  for (const part of Object.keys(parts)) {
    if (part === "crafted") {
      texts.push(parts[part] + " crafted");
    } else {
      places[part] = parts[part];
    }
  }
  if (Object.keys(places).length > 0) {
    texts.unshift(wherePlaced(places, total));
  }
  return texts.join(", ");
}

function countedItems(items: Map<string, CountedItem>, keyPrefix: string, withDetail: boolean): ChecklistItem[] {
  const list: ChecklistItem[] = [];
  for (const [key, item] of items) {
    let detail = "";
    if (withDetail) {
      detail = partsText(item.parts, item.count);
    }
    list.push({ key: keyPrefix + key, itemId: Number(key), quantity: item.count + "×", detail: detail });
  }
  return list;
}

function plainLine(key: string, tick: TickKind, done: boolean, label: string, note: string, items: ChecklistItem[]): ChecklistLine {
  return { key: key, tick: tick, done: done, label: label, labelStart: label, person: "", personClass: "", labelEnd: "", note: note, items: items, hasCost: false, hasPrice: false, cost: 0, postage: 0, pattern: null };
}

function taskLine(saved: SavedGuide, key: string, savedAt: number, label: string, note: string, items: ChecklistItem[]): ChecklistLine {
  return plainLine(key, "task", isTaskDone(saved, key, savedAt), label, note, items);
}

export function partLine(key: string, done: boolean, label: string, note: string, items: ChecklistItem[]): ChecklistLine {
  return plainLine(key, "made", done, label, note, items);
}

function buyLine(row: MaterialRow): ChecklistLine {
  let note = "on the auction house";
  if (row.fromVendor) {
    note = "from a vendor";
  }
  if (row.moreLater) {
    note += ", more later";
  }
  return { key: row.key, tick: "bought", done: row.bought, label: "Buy", labelStart: "Buy", person: "", personClass: "", labelEnd: "", note: note, items: [{ key: row.key, itemId: row.itemId, quantity: row.quantity, detail: "" }], hasCost: true, hasPrice: row.hasPrice, cost: row.cost, postage: 0, pattern: null };
}

function patternLine(saved: SavedGuide, checklist: StageChecklist, lesson: LessonRow, label: string, note: string): ChecklistLine {
  const key = taskKey(checklist.rankName, ["pattern", lesson.key]);
  const hasCost = lesson.hasCost && lesson.heldBy === null;
  return { key: key, tick: "task", done: isTaskDone(saved, key) || checklist.knownRecipeIds.indexOf(lesson.key) !== -1, label: label, labelStart: label, person: "", personClass: "", labelEnd: "", note: note, items: [], hasCost: hasCost, hasPrice: hasCost, cost: lesson.cost, postage: 0, pattern: lesson };
}

function heldPatternLine(saved: SavedGuide, checklist: StageChecklist, lesson: LessonRow): ChecklistLine {
  const holding = lesson.heldBy as Holding;
  if (holding.character === checklist.ownName && holding.place !== "bags") {
    return patternLine(saved, checklist, lesson, "Take and learn", wherePlaced({ [holding.place]: 1 }, 1));
  }
  return patternLine(saved, checklist, lesson, "Learn", "");
}

function isNotHeld(lesson: LessonRow): boolean {
  return lesson.heldBy === null;
}

function isHeld(lesson: LessonRow): boolean {
  return lesson.heldBy !== null;
}

function heldPatternLines(saved: SavedGuide, checklist: StageChecklist): ChecklistLine[] {
  return checklist.patterns.filter(isHeld).map(function lineOf(lesson) {
    return heldPatternLine(saved, checklist, lesson);
  });
}

function receivedFrom(items: Map<string, CountedItem>): Map<string, Map<string, CountedItem>> {
  const bySender = new Map<string, Map<string, CountedItem>>();
  for (const [key, item] of items) {
    const separator = key.lastIndexOf("|");
    const sender = key.slice(0, separator);
    const fromSender = bySender.get(sender) || new Map<string, CountedItem>();
    fromSender.set(key.slice(separator + 1), item);
    bySender.set(sender, fromSender);
  }
  return bySender;
}

function withPerson(line: ChecklistLine, labelStart: string, person: string, personClass: string, labelEnd: string): ChecklistLine {
  return Object.assign(line, { labelStart: labelStart, person: person, personClass: personClass, labelEnd: labelEnd });
}

function partKeys(parts: AltPart[], counts: (part: AltPart) => boolean, keyParts: (string | number)[]): string {
  return joinedTaskKey(parts.filter(counts).map(function keyOf(part) {
    return taskKey(part.rankName, keyParts);
  }));
}

function collectLine(saved: SavedGuide, checklist: StageChecklist, key: string, collector: string, sender: string, items: Map<string, CountedItem>): ChecklistLine {
  const line = taskLine(saved, key, newestSaveOf(checklist, collector), "Collect the mail from " + sender, "", countedItems(items, "collect|" + sender + "|", false));
  return withPerson(line, "Collect the mail from ", sender, checklist.lookOf(sender).nameClass, "");
}

function receivesFrom(sender: string): (part: AltPart) => boolean {
  return function receives(part: AltPart): boolean {
    return receivedFrom(part.tally.receives).has(sender);
  };
}

function altCollectLines(saved: SavedGuide, checklist: StageChecklist, parts: AltPart[], summed: CharacterTally): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  for (const [sender, items] of receivedFrom(summed.receives)) {
    lines.push(collectLine(saved, checklist, partKeys(parts, receivesFrom(sender), ["collect", summed.name, sender]), summed.name, sender, items));
  }
  return lines;
}

export function isBoughtByCharacter(buyer: string): (row: { buyer: string }) => boolean {
  return function boughtBy(row: { buyer: string }): boolean {
    return row.buyer === buyer;
  };
}

export function isAuctionRow(row: { fromVendor: boolean }): boolean {
  return !row.fromVendor;
}

export function isVendorRow(row: { fromVendor: boolean }): boolean {
  return row.fromVendor;
}

function shopRows(materials: MaterialRow[], buyer: string): MaterialRow[] {
  const rows = materials.filter(isBoughtByCharacter(buyer));
  return rows.filter(isAuctionRow).concat(rows.filter(isVendorRow));
}

function postageNote(postage: Postage): string {
  let note = "postage for " + postage.stacks + " stack";
  if (postage.stacks !== 1) {
    note += "s";
  }
  if (postage.mails > 1) {
    note += " in " + postage.mails + " mails";
  }
  return note;
}

function addUnpaidPostage(total: number, line: ChecklistLine): number {
  if (line.done) {
    return total;
  }
  return total + line.postage;
}

export function unpaidPostage(groups: ChecklistGroup[]): number {
  let total = 0;
  for (const group of groups) {
    total = group.lines.reduce(addUnpaidPostage, total);
  }
  return total;
}

export function unboughtPatterns(groups: ChecklistGroup[], stillCrafted: Set<number>): number {
  let total = 0;
  for (const group of groups) {
    for (const line of group.lines) {
      if (line.pattern !== null && !line.done && line.hasCost && stillCrafted.has(line.pattern.key)) {
        total += line.cost;
      }
    }
  }
  return total;
}

function sendsTo(recipient: string): (part: AltPart) => boolean {
  return function sends(part: AltPart): boolean {
    return part.tally.sends.has(recipient);
  };
}

function mailLines(saved: SavedGuide, checklist: StageChecklist, parts: AltPart[], summed: CharacterTally): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  for (const [recipient, items] of summed.sends) {
    let labelEnd = "";
    if (recipient === checklist.ownName) {
      labelEnd = " (your crafter)";
    }
    const postage = mailPostage(items);
    const line = taskLine(saved, partKeys(parts, sendsTo(recipient), ["mail", summed.name, recipient]), newestSaveOf(checklist, summed.name), "Mail to " + recipient + labelEnd, postageNote(postage), countedItems(items, "send|" + recipient + "|", true));
    lines.push(Object.assign(withPerson(line, "Mail to ", recipient, checklist.lookOf(recipient).nameClass, labelEnd), { hasCost: true, hasPrice: true, cost: postage.cost, postage: postage.cost }));
  }
  return lines;
}

export function craftsNote(crafts: number, made: number): string {
  if (crafts === made || crafts === 0) {
    return "";
  }
  return "makes " + made + ", " + Math.round(made / crafts) + " per craft";
}

function useText(use: string): string {
  if (use === "") {
    return "to mail";
  }
  return "for the " + craftingItem(Number(use)).name;
}

function compareUses(first: [string, number], second: [string, number]): number {
  return Number(first[0] === "") - Number(second[0] === "");
}

function craftNote(item: CraftedItem): string {
  const notes: string[] = [];
  const crafts = craftsNote(item.crafts, item.made);
  if (crafts) {
    notes.push(crafts);
  }
  const uses = Array.from(item.uses.entries()).sort(compareUses);
  if (uses.length > 1) {
    for (const [use, count] of uses) {
      notes.push(count + " " + useText(use));
    }
  } else if (uses.length === 1 && uses[0][0] !== "") {
    notes.push(useText(uses[0][0]));
  }
  return notes.join(", ");
}

function craftsItem(key: string): (part: AltPart) => boolean {
  return function crafts(part: AltPart): boolean {
    return part.tally.crafts.has(key);
  };
}

function craftLines(saved: SavedGuide, checklist: StageChecklist, parts: AltPart[], summed: CharacterTally): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  for (const [key, item] of craftsPartsFirst(summed.crafts)) {
    lines.push(taskLine(saved, partKeys(parts, craftsItem(key), ["craft", summed.name, key]), newestSaveOf(checklist, summed.name), "Craft", craftNote(item), [{ key: "craft|" + key, itemId: Number(key), quantity: item.crafts + "×", detail: "" }]));
  }
  return lines;
}

function altSubtitle(hasCollect: boolean, hasBuys: boolean, hasCrafts: boolean, hasMail: boolean): string {
  const parts = ["log in"];
  if (hasCollect) {
    parts.push("collect the mail");
  }
  if (hasBuys) {
    parts.push("buy");
  }
  if (hasCrafts) {
    parts.push("craft");
  }
  if (hasMail) {
    parts.push("mail");
  }
  return parts.join(", ");
}

function wholePlanNote(parts: AltPart[]): string {
  if (parts.length > 1) {
    return " for the whole plan";
  }
  return "";
}

function firstTipOfEachItem(tips: VendorTip[]): VendorTip[] {
  return tips.filter(function isFirstOfItem(tip, index) {
    return tips.findIndex(function hasSameItem(other) {
      return other.itemId === tip.itemId;
    }) === index;
  });
}

function tallyOfPart(part: AltPart): CharacterTally {
  return part.tally;
}

function takesForAlts(key: string): (part: AltPart) => boolean {
  return function takes(part: AltPart): boolean {
    return part.tally.bankForAlts.has(key);
  };
}

function takeLines(saved: SavedGuide, checklist: StageChecklist, parts: AltPart[], summed: CharacterTally): ChecklistLine[] {
  return countedItems(summed.bankForAlts, "take|", true).map(function lineOf(item) {
    return taskLine(saved, partKeys(parts, takesForAlts(String(item.itemId)), ["take", summed.name, item.itemId]), newestSaveOf(checklist, summed.name), "Take", "", [item]);
  });
}

interface AltWork {
  parts: AltPart[];
  summed: CharacterTally;
}

function altGroup(saved: SavedGuide, checklist: StageChecklist, work: AltWork): ChecklistGroup {
  const parts = work.parts;
  const summed = work.summed;
  const name = summed.name;
  const collect = altCollectLines(saved, checklist, parts, summed);
  const takes = takeLines(saved, checklist, parts, summed);
  const buys = parts.flatMap(function buysOf(part) {
    return shopRows(part.materials, name).map(buyLine);
  });
  const crafts = craftLines(saved, checklist, parts, summed);
  const mail = mailLines(saved, checklist, parts, summed);
  const tips = parts.flatMap(function tipsOf(part) {
    return part.vendorTips;
  });
  return {
    key: name,
    number: 0,
    look: checklist.lookOf(name),
    name: name,
    place: "",
    subtitle: altSubtitle(collect.length > 0, buys.length > 0, crafts.length > 0, mail.length > 0) + wholePlanNote(parts),
    lines: collect.concat(takes, buys, crafts, mail),
    bags: [],
    vendorTips: firstTipOfEachItem(tips),
    isShop: false,
    folds: true
  };
}

function sendsToAnotherAlt(part: AltPart, ownName: string): boolean {
  for (const recipient of part.tally.sends.keys()) {
    if (recipient !== ownName) {
      return true;
    }
  }
  return false;
}

function hasCrafts(part: AltPart): boolean {
  return part.tally.crafts.size > 0;
}

function groupOrder(parts: AltPart[], ownName: string): number {
  if (parts[0].tally.name === ownName) {
    return -1;
  }
  if (parts.some(function mailsAnAlt(part) { return sendsToAnotherAlt(part, ownName); })) {
    return 0;
  }
  if (parts.some(hasCrafts)) {
    return 1;
  }
  return 2;
}

function firstStages(stages: StageAlts[], ownName: string): Map<string, number> {
  const first = new Map<string, number>();
  const firstStillToDo = new Map<string, number>();
  stages.forEach(function noteAlts(stage, index) {
    for (const tally of stage.tallies) {
      if (tally.name !== ownName && !first.has(tally.name)) {
        first.set(tally.name, index);
      }
      if (tally.name !== ownName && !stage.stepsDone && !firstStillToDo.has(tally.name)) {
        firstStillToDo.set(tally.name, index);
      }
    }
  });
  for (const [name, index] of firstStillToDo) {
    first.set(name, index);
  }
  return first;
}

function altRecipients(stages: StageAlts[], ownName: string): Map<string, Set<string>> {
  const recipients = new Map<string, Set<string>>();
  for (const stage of stages) {
    for (const tally of stage.tallies) {
      for (const recipient of tally.sends.keys()) {
        if (tally.name !== ownName && recipient !== ownName) {
          const known = recipients.get(tally.name) || new Set<string>();
          known.add(recipient);
          recipients.set(tally.name, known);
        }
      }
    }
  }
  return recipients;
}

export function altStageIndexes(stages: StageAlts[], ownName: string): Map<string, number> {
  const placed = firstStages(stages, ownName);
  const recipients = altRecipients(stages, ownName);
  for (let round = 0; round < placed.size; round += 1) {
    for (const [sender, targets] of recipients) {
      for (const target of targets) {
        const targetStage = placed.get(target);
        const senderStage = placed.get(sender);
        if (targetStage !== undefined && senderStage !== undefined && targetStage < senderStage) {
          placed.set(sender, targetStage);
        }
      }
    }
  }
  return placed;
}

function noParts(): AltPart[] {
  return [];
}

function addCrafterMails(parts: AltPart[][], stage: StageAlts, own: CharacterTally, placed: Map<string, number>): void {
  let crafts = own.crafts;
  let bankForAlts = own.bankForAlts;
  let materials = stage.materials.filter(isBoughtByCharacter(own.name));
  parts.forEach(function addMailsOfStage(stageParts, index) {
    const sends = Array.from(own.sends).filter(function goesToAltHere(send) {
      return placed.get(send[0]) === index;
    });
    if (sends.length > 0) {
      stageParts.push({ rankName: stage.rankName, tally: Object.assign({}, own, { sends: new Map(sends), crafts: crafts, bankForAlts: bankForAlts }), materials: materials, vendorTips: [] });
      crafts = new Map();
      bankForAlts = new Map();
      materials = [];
    }
  });
}

export function altPartsByStage(stages: StageAlts[], ownName: string): AltPart[][] {
  const placed = altStageIndexes(stages, ownName);
  const parts = stages.map(noParts);
  for (const stage of stages) {
    for (const tally of stage.tallies) {
      const index = placed.get(tally.name);
      if (tally.name === ownName) {
        addCrafterMails(parts, stage, tally, placed);
      } else if (index !== undefined) {
        parts[index].push({ rankName: stage.rankName, tally: tally, materials: stage.materials.filter(isBoughtByCharacter(tally.name)), vendorTips: stage.vendorTips.filter(isBoughtByCharacter(tally.name)) });
      }
    }
  }
  return parts;
}

function materialsOf(part: AltPart): MaterialRow[] {
  return part.materials;
}

export function stageMaterials(stage: StageAlts, parts: AltPart[]): MaterialRow[] {
  return stage.materials.filter(isBoughtByCharacter("")).concat(parts.flatMap(materialsOf));
}

export function crafterTitle(ownName: string): string {
  if (ownName === "") {
    return "You";
  }
  return ownName;
}

function isVendorBuy(tip: VendorTip): boolean {
  return tip.buy;
}

function isVendorAvoid(tip: VendorTip): boolean {
  return !tip.buy;
}

function shopPlace(rows: MaterialRow[], patterns: LessonRow[], vendorTips: VendorTip[]): string {
  const places: string[] = [];
  if (rows.some(isAuctionRow) || patterns.some(isAuctionRow)) {
    places.push("auction house");
  }
  if (rows.some(isVendorRow) || patterns.some(isVendorRow) || vendorTips.some(isVendorBuy)) {
    places.push("vendor");
  }
  return "· " + places.join(" and ");
}

function crafterGroup(checklist: StageChecklist, key: string, place: string): ChecklistGroup {
  const name = crafterTitle(checklist.ownName);
  return { key: key, number: 0, look: checklist.lookOf(checklist.ownName), name: name, place: place, subtitle: "", lines: [], bags: [], vendorTips: [], isShop: false, folds: false };
}

function shopGroup(saved: SavedGuide, checklist: StageChecklist): ChecklistGroup {
  const rows = shopRows(checklist.materials, "");
  const patterns = checklist.patterns.filter(isNotHeld);
  const lines = rows.map(buyLine).concat(patterns.map(function lineOf(lesson) {
    return patternLine(saved, checklist, lesson, "Buy and learn", "");
  }));
  const vendorTips = checklist.vendorTips.filter(isBoughtByCharacter(""));
  return Object.assign(crafterGroup(checklist, "shop", shopPlace(rows, patterns, vendorTips)), { lines: lines, vendorTips: vendorTips, isShop: true, folds: true });
}

function altWorkOf(altParts: AltPart[]): AltWork[] {
  const byAlt = new Map<string, AltPart[]>();
  for (const part of altParts) {
    byAlt.set(part.tally.name, (byAlt.get(part.tally.name) || []).concat([part]));
  }
  return Array.from(byAlt.values()).map(function workOf(parts): AltWork {
    return { parts: parts, summed: summedTally(parts.map(tallyOfPart)) };
  });
}

function collectFromAlts(saved: SavedGuide, checklist: StageChecklist, works: AltWork[]): ChecklistLine[] {
  const lines: ChecklistLine[] = [];
  for (const work of works) {
    const items = work.summed.sends.get(checklist.ownName);
    if (items !== undefined) {
      lines.push(collectLine(saved, checklist, partKeys(work.parts, sendsTo(checklist.ownName), ["collect", checklist.ownName, work.summed.name]), checklist.ownName, work.summed.name, items));
    }
  }
  return lines;
}

function bankGroup(saved: SavedGuide, checklist: StageChecklist, own: CharacterTally | undefined, works: AltWork[]): ChecklistGroup {
  const lines = collectFromAlts(saved, checklist, works);
  let bags: ChecklistItem[] = [];
  if (own !== undefined) {
    for (const item of countedItems(own.bank, "bank|", true)) {
      lines.push(taskLine(saved, taskKey(checklist.rankName, ["take", item.itemId]), newestSaveOf(checklist, checklist.ownName), "Take", "", [item]));
    }
    bags = countedItems(own.bags, "bags|", false);
  }
  lines.push(...heldPatternLines(saved, checklist));
  return Object.assign(crafterGroup(checklist, "bank", "· bank and mailbox"), { lines: lines, bags: bags });
}

function hasContent(group: ChecklistGroup): boolean {
  return group.lines.length > 0 || group.bags.length > 0;
}

export function isOwnTally(ownName: string): (tally: CharacterTally) => boolean {
  return function isOwn(tally: CharacterTally): boolean {
    return tally.name === ownName;
  };
}

export function checklistGroups(saved: SavedGuide, checklist: StageChecklist): ChecklistGroup[] {
  const ownName = checklist.ownName;
  function compareAlts(first: AltWork, second: AltWork): number {
    return groupOrder(first.parts, ownName) - groupOrder(second.parts, ownName) || first.summed.name.localeCompare(second.summed.name);
  }
  const works = altWorkOf(checklist.altParts);
  const groups = works.slice().sort(compareAlts).map(function groupOf(work) {
    return altGroup(saved, checklist, work);
  });
  groups.push(shopGroup(saved, checklist));
  groups.push(bankGroup(saved, checklist, checklist.ownTally, works));
  return groups.filter(hasContent).map(function numbered(group, index) {
    return Object.assign(group, { number: checklist.firstNumber + index });
  });
}

function requirementRow(key: string, text: string, met: boolean, source: RecipeSourceView | null, cost: number): RequirementRow {
  if (met) {
    return { key: key, text: text, met: true, mark: "✓", classes: "guide-requirement guide-requirement-met", source: source, cost: cost };
  }
  return { key: key, text: text, met: false, mark: "○", classes: "guide-requirement", source: source, cost: cost };
}

export const TRAINING_REQUIREMENT = "training";

export function requirementRows(requirements: StageRequirements): RequirementRow[] {
  const skill = requirements.skill;
  const rows: RequirementRow[] = [];
  if (requirements.training) {
    rows.push(requirementRow(TRAINING_REQUIREMENT, requirements.training, skill !== null && skill > requirements.from, requirements.trainers, requirements.trainingCost));
  }
  for (const tool of requirements.tools) {
    let text = tool.name;
    if (!tool.owned) {
      text += ", made or bought below";
    }
    rows.push(requirementRow("tool:" + tool.name, text, tool.owned, null, 0));
  }
  return rows;
}

function addDone(total: number, line: ChecklistLine): number {
  if (line.done) {
    return total + 1;
  }
  return total;
}

export function checklistDone(lines: ChecklistLine[]): number {
  return lines.reduce(addDone, 0);
}

export interface GroupSummary {
  progress: string;
  cost: number;
  done: boolean;
}

function addUnpaid(total: number, line: ChecklistLine): number {
  if (line.done || !line.hasCost) {
    return total;
  }
  return total + line.cost;
}

export function groupSummary(group: ChecklistGroup): GroupSummary {
  if (group.lines.length === 0) {
    return { progress: "", cost: 0, done: false };
  }
  const done = checklistDone(group.lines);
  return { progress: done + " of " + group.lines.length + " done", cost: group.lines.reduce(addUnpaid, 0), done: done === group.lines.length };
}

export function foldWrapperTag(folds: boolean): string {
  if (folds) {
    return "details";
  }
  return "section";
}

export function foldHeadTag(folds: boolean, plainHead: string): string {
  if (folds) {
    return "summary";
  }
  return plainHead;
}

interface GroupWrapperAttributes {
  open?: boolean;
}

function groupWrapperAttributes(group: ChecklistGroup, summary: GroupSummary): GroupWrapperAttributes {
  if (group.folds) {
    return { open: !summary.done };
  }
  return {};
}

function groupPanelClasses(summary: GroupSummary): string {
  if (summary.done) {
    return "panel guide-group guide-group-done";
  }
  return "panel guide-group";
}

interface ChecklistGroupView {
  summary: GroupSummary;
  wrapperTag: string;
  headTag: string;
  wrapperAttributes: GroupWrapperAttributes;
  groupClasses: string;
  showsTickAll: boolean;
  showsCopyButtons: boolean;
  hasBags: boolean;
  hasVendorTips: boolean;
  hasVendorBuys: boolean;
  hasVendorAvoids: boolean;
  vendorBuys: VendorTip[];
  vendorAvoids: VendorTip[];
}

export function professionGuideChecklistGroupView(group: ChecklistGroup, hasMaterials: boolean, hasToBuy: boolean): ChecklistGroupView {
  const summary = groupSummary(group);
  const vendorBuys = group.vendorTips.filter(isVendorBuy);
  const vendorAvoids = group.vendorTips.filter(isVendorAvoid);
  return {
    summary: summary,
    wrapperTag: foldWrapperTag(group.folds),
    headTag: foldHeadTag(group.folds, "div"),
    wrapperAttributes: groupWrapperAttributes(group, summary),
    groupClasses: groupPanelClasses(summary),
    showsTickAll: group.isShop && hasMaterials,
    showsCopyButtons: group.isShop && hasToBuy,
    hasBags: group.bags.length > 0,
    hasVendorTips: group.vendorTips.length > 0,
    hasVendorBuys: vendorBuys.length > 0,
    hasVendorAvoids: vendorAvoids.length > 0,
    vendorBuys: vendorBuys,
    vendorAvoids: vendorAvoids
  };
}

function checkTextClasses(line: ChecklistLine): string {
  if (line.items.length > 1) {
    return "guide-check-text guide-check-stacked";
  }
  return "guide-check-text";
}

function checkLineClasses(line: ChecklistLine): string {
  if (line.done) {
    return "guide-check-line guide-check-done";
  }
  return "guide-check-line";
}

export function skipPlanningKey(recipeId: number): string {
  return "skip:" + recipeId;
}

function skipLabel(line: ChecklistLine): string {
  if (line.pattern === null) {
    return "";
  }
  return planningLabel(skipPlanningKey(line.pattern.key), "Skip this pattern");
}

function visibleSkipNote(line: ChecklistLine): SkipNote | null {
  if (line.pattern === null || planning.key === skipPlanningKey(line.pattern.key)) {
    return null;
  }
  return line.pattern.skipNote;
}

interface ChecklistLineView {
  lineClasses: string;
  textClasses: string;
  busy: boolean;
  skipLabel: string;
  skipNote: SkipNote | null;
}

export function professionGuideChecklistLineView(line: ChecklistLine): ChecklistLineView {
  return { lineClasses: checkLineClasses(line), textClasses: checkTextClasses(line), busy: planning.busy, skipLabel: skipLabel(line), skipNote: visibleSkipNote(line) };
}
