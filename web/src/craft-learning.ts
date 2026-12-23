import "./legacy.ts";
import { buyOneListedOffer, listedAuctionOffer } from "./crafting-plan.ts";
import type { Recipe, Supply } from "./crafting-plan.ts";
import { isTaughtByTrainer, trainerFee } from "./profession-recipes.ts";
import type { ReputationRequirement } from "./types.ts";

export interface FavorItem {
  favor: number;
  tier?: number;
}

type LearnWay = "known" | "held" | "trainer" | "vendor" | "auction" | "favor" | "quest";

export interface CraftLearning {
  way: LearnWay;
  price: number;
  favor?: number;
  reputation?: ReputationRequirement;
  quest?: string;
}

export function trainerLearning(recipe: Recipe): CraftLearning | null {
  if (!isTaughtByTrainer(recipe)) {
    return null;
  }
  return { way: "trainer", price: trainerFee(recipe.id) };
}

function vendorLearning(patternId: number, price: number): CraftLearning {
  const standing = ((window.FOREVER_VENDOR_REPUTATIONS || { patterns: {} }).patterns || {})[patternId];
  if (standing === undefined) {
    return { way: "vendor", price: price };
  }
  return { way: "vendor", price: price, reputation: { factionId: standing[0], tier: standing[1] } };
}

export function goldLearning(patternId: number, supply: Supply): CraftLearning | null {
  const offer = buyOneListedOffer(patternId, supply);
  if (offer === null) {
    return null;
  }
  if (offer.where === "vendor") {
    return vendorLearning(patternId, offer.price);
  }
  return { way: "auction", price: offer.price };
}

export function auctionLearning(patternId: number, supply: Supply): CraftLearning | null {
  const offer = listedAuctionOffer(patternId, supply);
  if (offer === null) {
    return null;
  }
  return { way: "auction", price: offer.price };
}

export function favorLearning(patternId: number, factionType: string): CraftLearning | null {
  const favorItem = (window.FOREVER_FAVOR_ITEMS || {})[patternId];
  if (favorItem === undefined) {
    return null;
  }
  if (favorItem.tier === undefined) {
    return { way: "favor", price: 0, favor: favorItem.favor };
  }
  return { way: "favor", price: 0, favor: favorItem.favor, reputation: { factionId: window.GAME_RULES.favorFactionIds[factionType], tier: favorItem.tier } };
}
