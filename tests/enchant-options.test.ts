import test from "node:test";
import assert from "node:assert/strict";
import { resetPlanner } from "./helpers/realm.ts";
import { inventoryCharacter, inventoryOf, listed, questieDetails, questieItem, sampleItem, slotOf, tsmPrices, useRecipes } from "./helpers/fixtures.ts";
import type { InventoryCharacter, Recipe } from "../web/src/crafting-plan.ts";
import { enchantOffers, enchantOptions, offersForSlot } from "../web/src/enchant-options.ts";
import type { EnchantablePiece, EnchantOffer, EnchantOption } from "../web/src/enchant-options.ts";
import { withEnchant } from "../web/src/enchants.ts";
import { characterWeights } from "../web/src/scoring.ts";
import type { PlannerState } from "../web/src/state.ts";
import type { Character, EnchantData, EnchantEffect, EnchantItem, Item, QuestieQuest, Snapshot, Weights } from "../web/src/types.ts";

const DUST = 10;
const ESSENCE = 11;
const LEATHER = 12;
const PATTERN = 20;
const KIT = 30;
const SMALL_AGILITY = 1;
const BIG_AGILITY = 2;
const HUGE_AGILITY = 3;
const KIT_ENCHANT = 4;
const HIT_ENCHANT = 5;
const SMALL_RECIPE = 101;
const BIG_RECIPE = 102;
const HIT_RECIPE = 105;
const KIT_RECIPE = 130;
const GLOVES_ONLY = 0;
const ARMOR = 1;
const WEIGHTS: Weights = { AGILITY: 1 };

interface Player {
  character: Character;
  snapshot: Snapshot;
  state: PlannerState;
}

function agility(amount: number): EnchantEffect {
  return { text: "Agility +" + amount, stats: { AGILITY: amount } };
}

function enchantRecipe(recipeId: number, reagents: Recipe["reagents"], teachingItemId?: number): Recipe {
  return { id: recipeId, profession: "Enchanting", itemId: null, quantity: 1, reagents: reagents, teachingItemId: teachingItemId };
}

function kitRecipe(): Recipe {
  return { id: KIT_RECIPE, profession: "Leatherworking", itemId: KIT, quantity: 1, reagents: [[LEATHER, 4]] };
}

function enchantData(recipes: EnchantData["recipes"], items: EnchantData["items"]): EnchantData {
  return {
    effects: {
      [SMALL_AGILITY]: agility(10),
      [BIG_AGILITY]: agility(14),
      [HUGE_AGILITY]: agility(15),
      [KIT_ENCHANT]: agility(8),
      [HIT_ENCHANT]: { text: "Hit +2%", stats: { HIT_RATING: 20 } }
    },
    recipes: recipes,
    items: items,
    fits: [[{ slots: ["HAND"] }], [{ slots: ["HAND", "FEET"], subclasses: ["Leather"] }]]
  };
}

function setUp(): Player {
  const player = resetPlanner();
  player.snapshot.faction = "Horde";
  window.FOREVER_CRAFTING_ITEMS = { [KIT]: { name: "Sturdy Kit", quality: "COMMON", icon: null } };
  window.FOREVER_ENCHANTS = enchantData({ [SMALL_RECIPE]: [SMALL_AGILITY, GLOVES_ONLY] }, {});
  useRecipes([enchantRecipe(SMALL_RECIPE, [[DUST, 2], [ESSENCE, 1]])]);
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(100), [ESSENCE]: listed(500) } });
  return player;
}

function offersFor(player: Player): EnchantOffer[] {
  return enchantOffers(player.snapshot, player.character, player.state);
}

function makerOf(offer: EnchantOffer | EnchantOption): string {
  const maker = offer.choice.maker;
  if (maker.kind === "alt") {
    return maker.name;
  }
  return maker.kind;
}

function enchanter(name: string, recipeIds: number[], fields?: Partial<InventoryCharacter>): InventoryCharacter {
  return inventoryCharacter(name, Object.assign({ professions: [{ name: "Enchanting", recipeIds: recipeIds }] }, fields));
}

function learnEnchanting(player: Player, recipeIds: number[]): void {
  player.snapshot.professions = [{ name: "Enchanting", skillPoints: 300, recipeIds: recipeIds }];
}

function gloves(fields?: Partial<Item>): Item {
  return sampleItem(Object.assign({ id: 50, slot: "HAND", stats: { AGILITY: 40 } }, fields));
}

function pieceOf(item: Item, fields?: Partial<EnchantablePiece>): EnchantablePiece {
  return Object.assign({ item: item, slotDefinition: slotOf("HANDS"), isBound: false, wornFromLevel: 40 }, fields);
}

function namesOf(options: EnchantOption[]): string[] {
  return options.map(function nameAndMaker(option) {
    return option.choice.name + " by " + makerOf(option);
  });
}

function optionsFor(player: Player, piece: EnchantablePiece): EnchantOption[] {
  return enchantOptions(piece, offersFor(player), WEIGHTS, player.snapshot);
}

test("an enchant you know is made by you and costs its materials", function makesOwnEnchant() {
  const player = setUp();
  learnEnchanting(player, [SMALL_RECIPE]);
  assert.deepEqual(offersFor(player).map(function choiceOf(offer) { return offer.choice; }), [
    { enchantId: SMALL_AGILITY, name: "Agility +10", maker: { kind: "self" }, cost: 700, materials: [{ id: DUST, quantity: 2 }, { id: ESSENCE, quantity: 1 }] }
  ]);
});

test("without enchant data there is nothing to offer", function offersNothingWithoutData() {
  const player = setUp();
  window.FOREVER_ENCHANTS = undefined;
  assert.deepEqual(offersFor(player), []);
});

test("an enchant with a material that has no price is left out", function leavesOutUnpriced() {
  const player = setUp();
  learnEnchanting(player, [SMALL_RECIPE]);
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(100) } });
  assert.deepEqual(offersFor(player), []);
});

test("an alt on your side enchants gear that isn't bound; bound gear needs another player", function altEnchantsUnbound() {
  const player = setUp();
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero"), enchanter("Rune Alt", [SMALL_RECIPE])]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves()))), ["Agility +10 by Rune Alt", "Agility +10 by other"]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves(), { isBound: true }))), ["Agility +10 by other"]);
  learnEnchanting(player, [SMALL_RECIPE]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves(), { isBound: true }))), ["Agility +10 by self"]);
});

test("an alt of the other faction or ruleset can't enchant for you", function ignoresAltsOutOfScope() {
  const player = setUp();
  player.state.inventory = inventoryOf([enchanter("Ally Alt", [SMALL_RECIPE], { faction: "Alliance" }), enchanter("Rival Alt", [SMALL_RECIPE], { ruleset: "PvP" })]);
  assert.deepEqual(offersFor(player).map(makerOf), ["other"]);
});

function patternQuest(): QuestieQuest {
  return { id: 77, name: "Dust to Dust", zone: "Durotar", questLevel: 30, requiredLevel: 25, faction: null, classes: 0, races: 0, exclusiveTo: [], requiredSkill: null, requiredReputation: null };
}

test("another player is named only when others can learn the recipe: from a trainer, or a pattern that is sold, drops or is a reward and is in the game", function checksOthersCanLearn() {
  const player = setUp();
  assert.deepEqual(offersFor(player).map(makerOf), ["other"], "a trainer teaches it");
  window.FOREVER_RECIPE_LEVELS = { [SMALL_RECIPE]: [50, 60, 70, 80] };
  window.FOREVER_TRAINING_COSTS = { recipes: {}, ranks: {}, notFromTrainers: [SMALL_RECIPE] };
  assert.deepEqual(offersFor(player), [], "no trainer and no pattern");
  useRecipes([enchantRecipe(SMALL_RECIPE, [[DUST, 1]], PATTERN)]);
  assert.deepEqual(offersFor(player), [], "a pattern nobody can get");
  player.state.questie = questieDetails({ items: { [PATTERN]: questieItem([]) } });
  assert.deepEqual(offersFor(player), [], "a pattern Questie knows no source for");
  player.state.questie = questieDetails({ items: { [PATTERN]: questieItem([{ type: "drop", npcId: 7, npc: "Hexer" }]) } });
  assert.deepEqual(offersFor(player).map(makerOf), ["other"], "a pattern that drops");
  player.state.questie = questieDetails({ items: { [PATTERN]: questieItem([], { quests: [patternQuest()] }) } });
  assert.deepEqual(offersFor(player).map(makerOf), ["other"], "a pattern that is only a quest reward");
  player.state.questie = null;
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(100), [PATTERN]: { marketValue: 9000 } } });
  assert.deepEqual(offersFor(player).map(makerOf), ["other"], "a pattern with a price");
  window.FOREVER_ITEM_SCAN = { gameVersion: "", gameBuild: "", scannedAt: "", notInGame: [PATTERN] };
  assert.deepEqual(offersFor(player), [], "a pattern that isn't in the game yet");
  learnEnchanting(player, [SMALL_RECIPE]);
  assert.deepEqual(offersFor(player).map(makerOf), ["self"], "you know it all the same");
});

test("an enchant whose recipe needs something nobody can get yet is left out, also when you know it", function leavesOutUncraftable() {
  const player = setUp();
  learnEnchanting(player, [SMALL_RECIPE]);
  assert.deepEqual(offersFor(player).map(makerOf), ["self"]);
  window.FOREVER_ITEM_SCAN = { gameVersion: "", gameBuild: "", scannedAt: "", notInGame: [ESSENCE] };
  assert.deepEqual(offersFor(player), []);
});

function useKit(needs: Partial<EnchantItem>): void {
  window.FOREVER_ENCHANTS = enchantData({}, { [KIT]: Object.assign({ enchant: KIT_ENCHANT, fits: ARMOR, requiredLevel: 20 }, needs) });
}

function setUpKit(kitPrice: number | null): Player {
  const player = setUp();
  useKit({});
  useRecipes([kitRecipe()]);
  player.state.tsm = tsmPrices({ prices: { [LEATHER]: listed(100) } });
  if (kitPrice !== null) {
    player.state.tsm.prices[KIT] = listed(kitPrice);
  }
  return player;
}

function leatherworker(name: string): InventoryCharacter {
  return inventoryCharacter(name, { professions: [{ name: "Leatherworking", recipeIds: [KIT_RECIPE] }] });
}

test("a kit is bought while listed, named by its item, and not offered when nobody sells or makes it", function buysKit() {
  const player = setUpKit(900);
  assert.deepEqual(offersFor(player).map(function choiceOf(offer) { return offer.choice; }), [
    { enchantId: KIT_ENCHANT, name: "Sturdy Kit", maker: { kind: "auction" }, cost: 900, materials: [] }
  ]);
  assert.deepEqual(offersFor(setUpKit(null)), []);
  const unlisted = setUpKit(null);
  unlisted.state.tsm = tsmPrices({ prices: { [LEATHER]: listed(100), [KIT]: { marketValue: 900 } } });
  assert.deepEqual(offersFor(unlisted), [], "a price without a listing buys nothing");
});

test("a kit your own character makes is made when that's cheaper or none is listed", function makesKit() {
  const cheaperToMake = setUpKit(900);
  cheaperToMake.state.inventory = inventoryOf([leatherworker("Hide Alt")]);
  const made = offersFor(cheaperToMake)[0].choice;
  assert.deepEqual([made.maker, made.cost, made.materials], [{ kind: "alt", name: "Hide Alt" }, 400, [{ id: LEATHER, quantity: 4 }]]);
  const cheaperToBuy = setUpKit(300);
  cheaperToBuy.state.inventory = inventoryOf([leatherworker("Hide Alt")]);
  assert.deepEqual(offersFor(cheaperToBuy).map(makerOf), ["auction"]);
  const notListed = setUpKit(null);
  notListed.snapshot.professions = [{ name: "Leatherworking", skillPoints: 300, recipeIds: [KIT_RECIPE] }];
  assert.deepEqual(offersFor(notListed).map(makerOf), ["self"]);
});

test("a kit from a recipe that makes two costs half its materials", function sharesKitMaterials() {
  const player = setUpKit(250);
  useRecipes([Object.assign(kitRecipe(), { quantity: 2 })]);
  player.state.inventory = inventoryOf([leatherworker("Hide Alt")]);
  const [offer] = offersFor(player);
  assert.deepEqual([makerOf(offer), offer.choice.cost], ["Hide Alt", 200]);
});

test("a kit works on bound gear too, whoever makes it, but not on gear worn from below its level or of another kind", function kitFitsBoundGear() {
  const player = setUpKit(null);
  player.state.inventory = inventoryOf([leatherworker("Hide Alt")]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves(), { isBound: true }))), ["Sturdy Kit by Hide Alt"]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves(), { wornFromLevel: 20 }))), ["Sturdy Kit by Hide Alt"]);
  assert.deepEqual(optionsFor(player, pieceOf(gloves(), { wornFromLevel: 19 })), []);
  assert.deepEqual(optionsFor(player, pieceOf(gloves({ itemSubclass: "Cloth" }))), []);
});

test("a kit that asks for a profession skill is offered only to a character with that skill, whatever an alt has", function kitNeedsSkill() {
  const player = setUpKit(900);
  useKit({ skill: ["Blacksmithing", 165] });
  player.state.inventory = inventoryOf([inventoryCharacter("Forge Alt", { professions: [{ name: "Blacksmithing", recipeIds: [] }] })]);
  assert.deepEqual(offersFor(player), []);
  player.snapshot.professions = [{ name: "Blacksmithing", skillPoints: 164, recipeIds: [] }];
  assert.deepEqual(offersFor(player), []);
  player.snapshot.professions = [{ name: "Blacksmithing", skillPoints: 165, recipeIds: [] }];
  assert.deepEqual(offersFor(player).map(makerOf), ["auction"]);
});

test("a kit goes only on gear of the item level it asks for, and on gear whose item level isn't known", function kitNeedsItemLevel() {
  const player = setUpKit(900);
  useKit({ itemLevel: 25 });
  assert.deepEqual(optionsFor(player, pieceOf(gloves({ itemLevel: 24 }))), []);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves({ itemLevel: 25 })))), ["Sturdy Kit by auction"]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves({ itemLevel: undefined })))), ["Sturdy Kit by auction"]);
});

function suggestedNames(player: Player): string[] {
  return offersForSlot(slotOf("HANDS"), offersFor(player), WEIGHTS).offers.map(function nameOf(offer) {
    return offer.choice.name;
  });
}

test("an enchant is suggested only while your characters on that auction house have the gold for it together", function needsGoldTogether() {
  const player = setUp();
  const hero = inventoryCharacter("Test Hero", { money: 400 });
  player.state.inventory = inventoryOf([hero, inventoryCharacter("Bank Alt", { money: 299 }), inventoryCharacter("Ally Alt", { money: 90000, faction: "Alliance" })]);
  assert.deepEqual(suggestedNames(player), []);
  assert.equal(offersForSlot(slotOf("HANDS"), offersFor(player), WEIGHTS).mostAdded, 0);
  player.state.inventory = inventoryOf([hero, inventoryCharacter("Bank Alt", { money: 300 })]);
  assert.deepEqual(suggestedNames(player), ["Agility +10"]);
});

test("a save without bags still says what gold the character has", function countsOwnGoldWithoutBags() {
  const player = setUp();
  player.snapshot.money = 699;
  assert.deepEqual(suggestedNames(player), []);
  player.state.inventory = inventoryOf([inventoryCharacter("Bank Alt", { money: 1 })]);
  assert.deepEqual(suggestedNames(player), ["Agility +10"]);
});

test("a kit costs gold too, and without any saved gold nothing is held back", function needsGoldForKits() {
  const player = setUpKit(900);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero", { money: 899 })]);
  assert.deepEqual(suggestedNames(player), []);
  player.state.inventory = inventoryOf([inventoryCharacter("Test Hero")]);
  assert.deepEqual(suggestedNames(player), ["Sturdy Kit"]);
  player.state.inventory = null;
  assert.deepEqual(suggestedNames(player), ["Sturdy Kit"]);
});

test("an enchant must add at least 5% to the item's own score", function needsFivePercent() {
  const player = setUp();
  const [option] = optionsFor(player, pieceOf(gloves({ stats: { AGILITY: 200 } })));
  assert.equal(option.gain, 10);
  assert.equal(option.item.enchantId, SMALL_AGILITY);
  assert.deepEqual(option.item.stats, { AGILITY: 210 });
  assert.deepEqual(optionsFor(player, pieceOf(gloves({ stats: { AGILITY: 201 } }))), []);
  assert.deepEqual(enchantOptions(pieceOf(gloves({ stats: {} })), offersFor(player), { STAMINA: 1 }, player.snapshot), [], "an enchant that does nothing for the spec");
});

function gainsOnStamina(stamina: number, agilityWeight: number): number[] {
  const player = setUp();
  const piece = pieceOf(gloves({ stats: { STAMINA: stamina } }));
  return enchantOptions(piece, offersFor(player), { STAMINA: 1, AGILITY: agilityWeight }, player.snapshot).map(function gainOf(option) {
    return option.gain;
  });
}

test("exactly 5% counts and 4.8% doesn't, also where the gain would round up to 5%", function countsExactShare() {
  assert.ok((25.2 - 24) / 24 < 0.05);
  assert.deepEqual(gainsOnStamina(24, 0.12), [1.2]);
  assert.deepEqual(gainsOnStamina(24, 0.116), []);
});

test("an enchant must add at least 1 point, however weak the item", function needsOnePoint() {
  assert.deepEqual(gainsOnStamina(2, 0.1), [1]);
  assert.deepEqual(gainsOnStamina(2, 0.096), []);
});

function setUpPriced(amounts: { small: number; big: number }, silver: { small: number; big: number }): Player {
  const player = setUp();
  window.FOREVER_ENCHANTS = Object.assign(enchantData({ [SMALL_RECIPE]: [SMALL_AGILITY, GLOVES_ONLY], [BIG_RECIPE]: [BIG_AGILITY, GLOVES_ONLY] }, {}), { effects: { [SMALL_AGILITY]: agility(amounts.small), [BIG_AGILITY]: agility(amounts.big) } });
  useRecipes([enchantRecipe(SMALL_RECIPE, [[DUST, silver.small]]), enchantRecipe(BIG_RECIPE, [[DUST, silver.big]])]);
  return player;
}

function firstNameAt(amounts: { small: number; big: number }, silver: { small: number; big: number }): string {
  return optionsFor(setUpPriced(amounts, silver), pieceOf(gloves()))[0].choice.name;
}

test("ten times the price must add half as much again: from 1g, from 10g and from 100g", function weighsEnchantPrices() {
  assert.equal(firstNameAt({ small: 10, big: 11 }, { small: 1, big: 99 }), "Agility +11", "both under 1g");
  assert.equal(firstNameAt({ small: 10, big: 14.9 }, { small: 99, big: 100 }), "Agility +10");
  assert.equal(firstNameAt({ small: 10, big: 15 }, { small: 99, big: 100 }), "Agility +15", "worth the same, so the bigger gain");
  assert.equal(firstNameAt({ small: 10, big: 14.9 }, { small: 999, big: 1000 }), "Agility +10");
  assert.equal(firstNameAt({ small: 10, big: 22.4 }, { small: 99, big: 1000 }), "Agility +10", "two steps dearer: 2.25 times");
  assert.equal(firstNameAt({ small: 10, big: 22.5 }, { small: 99, big: 1000 }), "Agility +22.5");
  assert.equal(firstNameAt({ small: 10, big: 33.7 }, { small: 1, big: 10000 }), "Agility +10");
  assert.equal(firstNameAt({ small: 10, big: 33.8 }, { small: 1, big: 10000 }), "Agility +33.8");
});

test("your own dearer enchant comes before another player's cheaper one when it adds as much", function weighsPriceAgainstMaker() {
  const player = setUpPriced({ small: 10, big: 10 }, { small: 50, big: 100 });
  learnEnchanting(player, [BIG_RECIPE]);
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves()))), ["Agility +10 by other", "Agility +10 by self"], "worth the same, so the cheaper one");
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(50) } });
  assert.deepEqual(namesOf(optionsFor(player, pieceOf(gloves()))), ["Agility +10 by self", "Agility +10 by other"]);
});

function setUpChoice(otherEnchant: number): Player {
  const player = setUp();
  window.FOREVER_ENCHANTS = enchantData({ [SMALL_RECIPE]: [SMALL_AGILITY, GLOVES_ONLY], [BIG_RECIPE]: [otherEnchant, GLOVES_ONLY] }, { [KIT]: { enchant: KIT_ENCHANT, fits: ARMOR, requiredLevel: 0 } });
  useRecipes([enchantRecipe(SMALL_RECIPE, [[DUST, 1]]), enchantRecipe(BIG_RECIPE, [[DUST, 5]]), kitRecipe()]);
  player.state.tsm = tsmPrices({ prices: { [DUST]: listed(100), [KIT]: listed(50) } });
  learnEnchanting(player, [SMALL_RECIPE]);
  return player;
}

test("your own characters come first: another player's enchant leads only when it adds half as much again as the best one you can make or buy", function prefersOwnEnchants() {
  assert.deepEqual(namesOf(optionsFor(setUpChoice(BIG_AGILITY), pieceOf(gloves()))), ["Agility +10 by self", "Agility +14 by other", "Sturdy Kit by auction"]);
  assert.deepEqual(namesOf(optionsFor(setUpChoice(HUGE_AGILITY), pieceOf(gloves()))), ["Agility +15 by other", "Agility +10 by self", "Sturdy Kit by auction"]);
});

function firstWithin(options: EnchantOption[], limit: number): string[] {
  return namesOf(options.filter(function isWithin(option) {
    return option.choice.cost <= limit;
  }).slice(0, 1));
}

test("the first option a price rule lets through is the one the own-characters-first rule picks among those it lets through", function walksInOrder() {
  const options = optionsFor(setUpChoice(HUGE_AGILITY), pieceOf(gloves()));
  assert.deepEqual(firstWithin(options, 500), ["Agility +15 by other"]);
  assert.deepEqual(firstWithin(options, 499), ["Agility +10 by self"]);
  assert.deepEqual(firstWithin(options, 99), ["Sturdy Kit by auction"]);
  assert.deepEqual(firstWithin(options, 49), []);
});

test("of two enchants that add the same, the cheaper one comes first", function prefersCheaper() {
  const player = setUp();
  window.FOREVER_ENCHANTS = enchantData({ [BIG_RECIPE]: [SMALL_AGILITY, GLOVES_ONLY], [SMALL_RECIPE]: [SMALL_AGILITY, GLOVES_ONLY] }, {});
  useRecipes([enchantRecipe(SMALL_RECIPE, [[DUST, 1]]), enchantRecipe(BIG_RECIPE, [[DUST, 5]])]);
  assert.deepEqual(optionsFor(player, pieceOf(gloves())).map(function costOf(option) { return option.choice.cost; }), [100, 500]);
});

test("on gear that is enchanted already, an option replaces that enchant and adds what it's better by", function replacesWornEnchant() {
  const player = setUpChoice(HUGE_AGILITY);
  const worn = withEnchant(gloves(), SMALL_AGILITY);
  const options = optionsFor(player, pieceOf(worn, { isBound: true }));
  assert.deepEqual(namesOf(options), ["Agility +15 by other"]);
  assert.equal(options[0].gain, 5);
  assert.deepEqual(options[0].item.stats, { AGILITY: 55 });
});

test("hit from an enchant counts only until the hit cap", function capsEnchantHit() {
  const player = setUp();
  player.character.playstyle = "questing";
  window.FOREVER_ENCHANTS = enchantData({ [HIT_RECIPE]: [HIT_ENCHANT, GLOVES_ONLY] }, {});
  useRecipes([enchantRecipe(HIT_RECIPE, [[DUST, 1]])]);
  const weights = characterWeights(player.character, player.snapshot);
  const piece = pieceOf(gloves({ stats: { AGILITY: 10 } }));
  const offers = offersFor(player);
  const [free] = enchantOptions(piece, offers, weights, player.snapshot);
  assert.ok(Math.abs(free.gain - 20 * weights.HIT_RATING) < 0.11);
  player.snapshot.equipment.HEAD = sampleItem({ id: 60, slot: "HEAD", stats: { HIT_RATING: 40 } });
  const [nearCap] = enchantOptions(piece, offers, weights, player.snapshot);
  assert.ok(Math.abs(nearCap.gain - 10 * weights.HIT_RATING) < 0.11);
  player.snapshot.equipment.HEAD = sampleItem({ id: 60, slot: "HEAD", stats: { HIT_RATING: 50 } });
  assert.deepEqual(enchantOptions(piece, offers, weights, player.snapshot), []);
});

test("a slot keeps only the enchants that add something for the spec, and knows the most one can add", function keepsUsefulOffers() {
  const player = setUpChoice(HUGE_AGILITY);
  const offers = offersFor(player);
  const useful = offersForSlot(slotOf("HANDS"), offers, WEIGHTS);
  assert.equal(useful.offers.length, offers.length);
  assert.ok(useful.mostAdded >= 15 && useful.mostAdded < 15.2);
  assert.deepEqual(offersForSlot(slotOf("HANDS"), offers, { STAMINA: 1 }), { offers: [], mostAdded: 0 });
});

test("a scope is offered only to a spec whose ranged damage counts", function keepsScopesFromMelee() {
  const player = setUpKit(900);
  const offers = offersFor(player);
  assert.equal(offersForSlot(slotOf("RANGED"), offers, { AGILITY: 1, RANGED_DPS: 5 }).offers.length, 1);
  assert.deepEqual(offersForSlot(slotOf("RANGED"), offers, WEIGHTS), { offers: [], mostAdded: 0 });
});
