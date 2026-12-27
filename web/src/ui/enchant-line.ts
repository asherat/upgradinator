import { craftingItem } from "../crafting-plan.ts";
import { enchantText } from "../enchants.ts";
import type { EnchantChoice, EnchantMaker } from "../types.ts";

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
