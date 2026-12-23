# Crafting page

Settled decisions for Upgradinator, part of the project guide ([CLAUDE.md](../../CLAUDE.md)). The crafting list, its crafter and its materials. Don't reopen one without a reason; update this page with the change.

- **No tie to the gear page**: it starts empty, and only "Craft all" fills it (`#items=`).
- **A bind-on-pickup material counts only in the crafter's own bags** (`canBeMailed`): an alt can't mail it. This holds for profession plans too.
- **Materials are shared down the list** (`sharesMaterials`, on by default): the first craft takes them, and what a batch makes beyond its own craft is stock for the crafts below, used before your characters' (`keepSpareParts`, `takingRank`, as in profession plans). Reorder with ↑ ↓; items that need no crafting come first and take materials first (`isReadyMade`, `planList`); one that uses a craft's spare parts stays with the crafts. Switched off, each craft is shown with all your materials, but the totals still count them once (`planListForTotals`).
- **The crafter is the selected character**, or, when the top bar prices at another ruleset or faction, the first character there (`crafterInScope`): its bags go first, its bind-on-pickup materials count and its Bartering prices vendors. The page names it under the heading ("Crafter: …", `crafterLine`). That pick holds for the open tab only (`chooseScope`; `saveCraftingList` leaves it out), so a later visit prices at the selected character's auction house again.
- **Ready-made is priced for what stock leaves** (`readyMadeCost`), like the plan's own cost.
- **A material's pick decides only the rest**: your characters' stock is used first, as on the professions page (`materialPicks` as `restChoices`), and its buttons price what's still needed, a craft by whole batches (`materialModeChoices`, `restTotal`); with nothing left to get it has none. The craft's own row keeps Have, and its pick ignores stock (`entryPick` as an override), so Craft there crafts even when you hold one.
- **Search suggests as you type** from 2 letters (`searchSuggestions`): starts-with first, with icon and profession. Hovering shows the item's tooltip (`craftedItemTooltip`); `items.js` loads on the first hover only (`loadItemData`).
- **A recipe says who knows it**, or what learning it costs and who sells the pattern (`knownByText`, `recipesToLearnCost`).
