import { craftingItem } from "../crafting-plan.ts";
import { enchantText } from "../enchants.ts";
import type { EnchantChoice, EnchantMaker, ItemSource } from "../types.ts";

function heldText(source: ItemSource): string {
  if (source.holder) {
    return ", on " + source.holder + ", in the " + String(source.place) + ": mail it";
  }
  return ", in your " + String(source.place);
}

function makerText(maker: EnchantMaker): string {
  if (maker.kind === "self") {
    return ", you can make it";
  }
  if (maker.kind === "alt") {
    return ", by " + maker.name;
  }
  if (maker.kind === "other") {
    return ", by another enchanter";
  }
  if (maker.kind === "owned") {
    return heldText(maker.source);
  }
  return "";
}

export function enchantLineText(choice: EnchantChoice): string {
  return "+ " + choice.name + makerText(choice.maker);
}

export function enchantName(enchantId: number): string {
  for (const [itemId, kit] of Object.entries(window.FOREVER_ENCHANTS?.items || {})) {
    if (kit.enchant === enchantId) {
      return craftingItem(Number(itemId)).name;
    }
  }
  return enchantText(enchantId);
}

export function materialsText(choice: EnchantChoice): string {
  return choice.materials.map(function materialText(material) {
    return material.quantity + " " + craftingItem(material.id).name;
  }).join(", ");
}
