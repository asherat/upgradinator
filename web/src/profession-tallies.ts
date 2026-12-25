import { MADE_EARLIER, collectNodes, marketCost, stackSize } from "./crafting-plan.ts";
import type { Holding, Plan, PlanNode, ShoppingLine, Supply, TakingLine } from "./crafting-plan.ts";
import { madeBy } from "./profession-material-tree.ts";

export interface CraftedItem {
  crafts: number;
  made: number;
  uses: Map<string, number>;
}

export interface CountedItem {
  count: number;
  parts: Record<string, number>;
}

export interface CharacterTally {
  name: string;
  receives: Map<string, CountedItem>;
  crafts: Map<string, CraftedItem>;
  sends: Map<string, Map<string, CountedItem>>;
  bank: Map<string, CountedItem>;
  bankForAlts: Map<string, CountedItem>;
  bags: Map<string, CountedItem>;
}

export interface MailedPattern {
  itemId: number;
  holding: Holding;
}

export interface AltCraft {
  crafter: string;
  itemId: number;
  crafts: number;
  made: number;
  buys: Record<string, number>;
}

function addCounted(items: Map<string, CountedItem>, key: string, count: number, part: string): void {
  const item = items.get(key) || { count: 0, parts: {} };
  item.count += count;
  item.parts[part] = (item.parts[part] || 0) + count;
  items.set(key, item);
}

function tallyOf(tallies: Map<string, CharacterTally>, name: string): CharacterTally {
  const known = tallies.get(name);
  if (known !== undefined) {
    return known;
  }
  const tally: CharacterTally = { name: name, receives: new Map(), crafts: new Map(), sends: new Map(), bank: new Map(), bankForAlts: new Map(), bags: new Map() };
  tallies.set(name, tally);
  return tally;
}

function addSend(tallies: Map<string, CharacterTally>, sender: string, recipient: string, itemId: number, count: number, part: string, ownName: string): void {
  const tally = tallyOf(tallies, sender);
  const items = tally.sends.get(recipient) || new Map<string, CountedItem>();
  addCounted(items, String(itemId), count, part);
  tally.sends.set(recipient, items);
  if (recipient !== ownName) {
    addCounted(tallyOf(tallies, recipient).receives, sender + "|" + itemId, count, sender);
  }
}

function tallyTaken(tallies: Map<string, CharacterTally>, node: PlanNode, ownName: string): void {
  const consumer = node.stockOwner || ownName;
  for (const holding of node.taken) {
    if (holding.character === MADE_EARLIER) {
      continue;
    }
    if (holding.character !== consumer) {
      addSend(tallies, holding.character, consumer, node.itemId, holding.count, holding.place, ownName);
    } else if (consumer === ownName && holding.place === "bags") {
      addCounted(tallyOf(tallies, ownName).bags, String(node.itemId), holding.count, holding.place);
    } else if (node.stockOwner === ownName) {
      addCounted(tallyOf(tallies, ownName).bankForAlts, String(node.itemId), holding.count, holding.place);
    } else if (consumer === ownName) {
      addCounted(tallyOf(tallies, ownName).bank, String(node.itemId), holding.count, holding.place);
    }
  }
}

function isCraftedByAlt(node: PlanNode, ownName: string): boolean {
  return node.crafter !== null && node.crafter !== ownName && node.craftCount > 0;
}

function tallyCraftedItems(tallies: Map<string, CharacterTally>, node: PlanNode, parent: PlanNode | null, ownName: string): void {
  for (const child of node.children) {
    tallyCraftedItems(tallies, child, node, ownName);
  }
  if (node.crafter === null || node.craftCount === 0) {
    return;
  }
  const crafts = tallyOf(tallies, node.crafter).crafts;
  const item = crafts.get(String(node.itemId)) || { crafts: 0, made: 0, uses: new Map<string, number>() };
  const made = madeBy(node);
  let use = "";
  if (parent !== null && parent.crafter === node.crafter && parent.craftCount > 0) {
    use = String(parent.itemId);
  }
  item.crafts += node.craftCount;
  item.made += made;
  item.uses.set(use, (item.uses.get(use) || 0) + made);
  crafts.set(String(node.itemId), item);
}

function tallyCraft(tallies: Map<string, CharacterTally>, node: PlanNode, ownName: string): void {
  const maker = node.crafter || ownName;
  const consumer = node.stockOwner || ownName;
  if (node.craftCount > 0 && maker !== consumer) {
    addSend(tallies, maker, consumer, node.itemId, madeBy(node), "crafted", ownName);
  }
}

export function craftsPartsFirst(crafts: Map<string, CraftedItem>): [string, CraftedItem][] {
  const seen = new Set<string>();
  const ordered: [string, CraftedItem][] = [];
  function add(item: CraftedItem, key: string): void {
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    for (const [partKey, part] of crafts) {
      if (part.uses.has(key)) {
        add(part, partKey);
      }
    }
    ordered.push([key, item]);
  }
  crafts.forEach(add);
  return ordered;
}

export function characterTallies(plans: Plan[], ownName: string, shopping: ShoppingLine[], patterns: MailedPattern[]): CharacterTally[] {
  const tallies = new Map<string, CharacterTally>();
  tallyOf(tallies, ownName);
  for (const pattern of patterns) {
    addSend(tallies, pattern.holding.character, ownName, pattern.itemId, 1, pattern.holding.place, ownName);
  }
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      tallyTaken(tallies, node, ownName);
      tallyCraft(tallies, node, ownName);
    }
  }
  for (const plan of plans) {
    tallyCraftedItems(tallies, plan.root, null, ownName);
  }
  for (const line of shopping) {
    if (line.buyer !== "") {
      tallyOf(tallies, line.buyer);
    }
  }
  return Array.from(tallies.values());
}

function partsFirst(node: PlanNode, collected: PlanNode[]): PlanNode[] {
  for (const child of node.children) {
    partsFirst(child, collected);
  }
  collected.push(node);
  return collected;
}

export function altCraftsOf(plans: Plan[], ownName: string): AltCraft[] {
  const crafts = new Map<string, AltCraft>();
  for (const plan of plans) {
    for (const node of partsFirst(plan.root, [])) {
      if (node.crafter === null || node.crafter === ownName || node.craftCount === 0) {
        continue;
      }
      const key = node.crafter + "|" + node.itemId;
      const craft = crafts.get(key) || { crafter: node.crafter, itemId: node.itemId, crafts: 0, made: 0, buys: {} };
      craft.crafts += node.craftCount;
      craft.made += madeBy(node);
      for (const child of node.children) {
        if (child.buyQuantity > 0) {
          craft.buys[child.itemId] = (craft.buys[child.itemId] || 0) + child.buyQuantity;
        }
      }
      crafts.set(key, craft);
    }
  }
  return Array.from(crafts.values());
}

const POSTAGE_PER_STACK = 30;
const ATTACHMENTS_PER_MAIL = 12;

export interface Postage {
  stacks: number;
  mails: number;
  cost: number;
}

export function mailPostage(items: Map<string, CountedItem>): Postage {
  let stacks = 0;
  for (const [key, item] of items) {
    stacks += Math.ceil(item.count / stackSize(Number(key)));
  }
  return { stacks: stacks, mails: Math.ceil(stacks / ATTACHMENTS_PER_MAIL), cost: stacks * POSTAGE_PER_STACK };
}

const SMALL_MAIL_LIMIT = 10000;
const SMALL_MAIL_SHARE = 0.1;

interface AltMail {
  items: Map<string, CountedItem>;
  worth: number;
}

function altMailOf(mails: Map<string, AltMail>, name: string): AltMail {
  const known = mails.get(name);
  if (known !== undefined) {
    return known;
  }
  const mail: AltMail = { items: new Map(), worth: 0 };
  mails.set(name, mail);
  return mail;
}

function worthBought(itemId: number, count: number, supply: Supply): number {
  const price = marketCost(itemId, supply);
  if (price === null) {
    return Infinity;
  }
  return price * count;
}

function addAltMails(mails: Map<string, AltMail>, node: PlanNode, ownName: string, supply: Supply): void {
  const consumer = node.stockOwner || ownName;
  for (const holding of node.taken) {
    if (holding.character === MADE_EARLIER || holding.character === consumer || holding.character === ownName) {
      continue;
    }
    const mail = altMailOf(mails, holding.character);
    addCounted(mail.items, String(node.itemId), holding.count, holding.place);
    mail.worth += worthBought(node.itemId, holding.count, supply);
  }
}

export function craftingAlts(plans: Plan[], ownName: string): Set<string> {
  const names = new Set<string>();
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      if (isCraftedByAlt(node, ownName) && node.crafter !== null) {
        names.add(node.crafter);
      }
    }
  }
  return names;
}

export function altsWithSmallMails(plans: Plan[], ownName: string, stepsCost: number, supply: Supply): string[] {
  const mails = new Map<string, AltMail>();
  for (const plan of plans) {
    for (const node of collectNodes(plan.root, [])) {
      addAltMails(mails, node, ownName, supply);
    }
  }
  const small: string[] = [];
  const crafting = craftingAlts(plans, ownName);
  const enough = Math.min(SMALL_MAIL_LIMIT, stepsCost * SMALL_MAIL_SHARE);
  for (const [name, mail] of mails) {
    if (!crafting.has(name) && mail.worth - mailPostage(mail.items).cost < enough) {
      small.push(name);
    }
  }
  return small;
}

function addCountedItems(total: Map<string, CountedItem>, added: Map<string, CountedItem>): void {
  for (const [key, item] of added) {
    const known = total.get(key) || { count: 0, parts: {} };
    total.set(key, { count: known.count + item.count, parts: addPlaceCounts(known.parts, item.parts) });
  }
}

function addCraftedItems(total: Map<string, CraftedItem>, added: Map<string, CraftedItem>): void {
  for (const [key, item] of added) {
    const known = total.get(key) || { crafts: 0, made: 0, uses: new Map<string, number>() };
    const uses = new Map(known.uses);
    for (const [use, count] of item.uses) {
      uses.set(use, (uses.get(use) || 0) + count);
    }
    total.set(key, { crafts: known.crafts + item.crafts, made: known.made + item.made, uses: uses });
  }
}

export function summedTally(tallies: CharacterTally[]): CharacterTally {
  const summed: CharacterTally = { name: tallies[0].name, receives: new Map(), crafts: new Map(), sends: new Map(), bank: new Map(), bankForAlts: new Map(), bags: new Map() };
  for (const tally of tallies) {
    addCountedItems(summed.receives, tally.receives);
    addCountedItems(summed.bank, tally.bank);
    addCountedItems(summed.bankForAlts, tally.bankForAlts);
    addCountedItems(summed.bags, tally.bags);
    addCraftedItems(summed.crafts, tally.crafts);
    for (const [recipient, items] of tally.sends) {
      const known = summed.sends.get(recipient) || new Map<string, CountedItem>();
      addCountedItems(known, items);
      summed.sends.set(recipient, known);
    }
  }
  return summed;
}

export function summedAltCrafts(lists: AltCraft[][]): AltCraft[] {
  const summed = new Map<string, AltCraft>();
  for (const list of lists) {
    for (const craft of list) {
      const key = craft.crafter + "|" + craft.itemId;
      const known = summed.get(key) || { crafter: craft.crafter, itemId: craft.itemId, crafts: 0, made: 0, buys: {} };
      known.crafts += craft.crafts;
      known.made += craft.made;
      for (const itemId of Object.keys(craft.buys)) {
        known.buys[itemId] = (known.buys[itemId] || 0) + craft.buys[itemId];
      }
      summed.set(key, known);
    }
  }
  return Array.from(summed.values());
}

function addPlaceCounts(total: Record<string, number>, added: Record<string, number>): Record<string, number> {
  const summed = Object.assign({}, total);
  for (const place of Object.keys(added)) {
    summed[place] = (summed[place] || 0) + added[place];
  }
  return summed;
}

export function summedTaking(lists: TakingLine[][]): TakingLine[] {
  const summed = new Map<string, TakingLine>();
  for (const list of lists) {
    for (const line of list) {
      const key = line.character + "|" + line.itemId + "|" + line.recipient;
      const known = summed.get(key);
      if (known === undefined) {
        summed.set(key, line);
      } else {
        summed.set(key, { character: line.character, itemId: line.itemId, places: addPlaceCounts(known.places, line.places), count: known.count + line.count, recipient: line.recipient });
      }
    }
  }
  return Array.from(summed.values());
}
