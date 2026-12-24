import "./legacy.ts";
import { questieDetail } from "./item-catalog.ts";
import { factionLetterOf, isVendorSourceFor } from "./prices.ts";
import { REPUTATION_TIER_NAMES } from "./questie.ts";
import type { CraftSource, FolderData, Item, ReputationRequirement, Snapshot } from "./types.ts";

const NEUTRAL_REPUTATION_TIER = 3;
const REPUTATION_TIERS_WITHIN_REACH = 1;

function reputationTier(snapshot: Snapshot, factionId: number): number {
  if (snapshot.reputations && snapshot.reputations[factionId] !== undefined) {
    return snapshot.reputations[factionId];
  }
  return NEUTRAL_REPUTATION_TIER;
}

function vendorReputation(item: Item, snapshot: Snapshot, folder: FolderData): ReputationRequirement | null {
  const reputations = window.FOREVER_VENDOR_REPUTATIONS;
  const detail = questieDetail(item, folder);
  if (reputations === undefined || reputations.items[item.id] === undefined || detail === null) {
    return null;
  }
  const tier = reputations.items[item.id];
  const letter = factionLetterOf(snapshot.factionType);
  for (const source of detail.sources) {
    const faction = reputations.templates[source.factionTemplate as number];
    if (faction !== undefined && isVendorSourceFor(source, letter)) {
      return { factionId: faction[0], tier: tier, text: "Requires " + faction[1] + " - " + REPUTATION_TIER_NAMES[tier] };
    }
  }
  return null;
}

function itemReputationRequirement(item: Item, snapshot: Snapshot, folder: FolderData): ReputationRequirement | null {
  if (item.reputationRequirement) {
    return { factionId: item.reputationRequirement.factionId, tier: item.reputationRequirement.tier, text: item.reputation };
  }
  return vendorReputation(item, snapshot, folder);
}

export function meetsReputation(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return true;
  }
  return reputationTier(snapshot, requirement.factionId) >= requirement.tier;
}

export function isTierWithinReach(snapshot: Snapshot, factionId: number, tier: number): boolean {
  return reputationTier(snapshot, factionId) >= tier - REPUTATION_TIERS_WITHIN_REACH;
}

export function isReputationWithinReach(item: Item, snapshot: Snapshot, folder: FolderData): boolean {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return true;
  }
  return isTierWithinReach(snapshot, requirement.factionId, requirement.tier);
}

export function reputationRequirementText(item: Item, snapshot: Snapshot, folder: FolderData): string {
  const requirement = itemReputationRequirement(item, snapshot, folder);
  if (requirement === null) {
    return "";
  }
  const current = REPUTATION_TIER_NAMES[reputationTier(snapshot, requirement.factionId)];
  if (meetsReputation(item, snapshot, folder)) {
    return requirement.text + " (you have it)";
  }
  return requirement.text + " (you're " + current + ")";
}

function factionName(factionId: number): string | null {
  const reputations = window.FOREVER_REPUTATIONS || {};
  for (const name of Object.keys(reputations)) {
    if (reputations[name].id === factionId) {
      return name;
    }
  }
  return null;
}

export function reputationNeedText(factionId: number, tier: number, snapshot: Snapshot): string {
  const current = REPUTATION_TIER_NAMES[reputationTier(snapshot, factionId)];
  const name = factionName(factionId);
  if (name === null) {
    return "Requires " + REPUTATION_TIER_NAMES[tier] + " reputation (you're " + current + ")";
  }
  return "Requires " + name + " - " + REPUTATION_TIER_NAMES[tier] + " (you're " + current + ")";
}

export function unmetLearningReputation(source: CraftSource, snapshot: Snapshot): ReputationRequirement | null {
  const learning = source.learning;
  if (learning === undefined || learning.reputation === undefined || reputationTier(snapshot, learning.reputation.factionId) >= learning.reputation.tier) {
    return null;
  }
  return learning.reputation;
}
