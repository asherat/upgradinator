import type { Plan, PlanNode } from "../../web/src/crafting-plan.ts";

export function planNodeOf(fields: Partial<PlanNode>): PlanNode {
  return Object.assign({
    itemId: 1, quantity: 1, available: 0, mode: "buy", taken: [], ownUsed: 0, buyQuantity: 0, buyOffer: null, craftCount: 0, recipe: null, children: [],
    cost: 0, missingPrice: false, canCraft: false, vendorTotal: null, auctionTotal: null, craftTotal: null, restCraftTotal: null, crafter: null, recommended: "buy", stockOwner: null
  }, fields);
}

export function planOf(root: PlanNode, readyMadeCost: number | null): Plan {
  return { entry: { itemId: root.itemId, quantity: root.quantity }, root: root, readyMadeCost: readyMadeCost };
}
