# Professions page

[Back to the README](../README.md)

## Making a plan

- Pick a character, a profession and a target skill (by default the end of the trainer rank you're in), then **Make a plan**. The plan uses your auction house's prices and picks the cheapest recipe for each skill point, leaving out recipes for items not in the game yet. Parts a later step needs are made early, while they still give points. Materials your characters already have in their bags, bank or mailbox count at what they would sell for, so cheap ones get used and expensive ones are kept for you to sell when a cheaper route exists.
- Every plan comes as two tabs:
  - **Sell to vendors** only counts what a vendor pays for what you make, so nothing you make has to find a buyer.
  - **Use the auction house** also counts selling on the auction house and disenchanting. It can cost less in the end, but you have to sell. Like the vendor plan, it spends extra only when that saves you at least a third of it. The tab says how much of what it pays back depends on auction house sales, or "same plan" when the auction house wouldn't change the plan.
- Under the form you choose whether to use crafts with a cooldown, and see the Working Overtime and Bartering ranks your character has.
- If QuestieDB or TradeSkillMaster is missing or couldn't be read, a note under the heading says what you're missing and where to get it.
- **Compare professions** shows what each crafting profession except Cooking and First Aid costs a new character to reach 150, 225 and 300, trainer ranks included, without Bartering or disenchanting, so the numbers are the same for anyone you share them with.

## Following the plan

- The plan is split by trainer rank. Each rank is a numbered checklist in the order you play it: mail an alt what it crafts with, log into each alt to collect, craft and mail, shop at the auction house and vendor, empty your bank and mailbox, then craft. An alt logs in once for the whole plan: everything it does comes in the first rank that needs it and that you haven't finished, with one mail for all of it. Tick each line as you go. A shopping or alt list folds away once it's all ticked, and so does a whole rank once everything in it is done: click its heading to open it again.
- Each rank says where to learn it: up to two trainers on your side who teach it (neutral ones only when your side has none), or for Expert Cooking and First Aid the book and who sells it. The book's price counts in the plan, unless you or an alt already has the book: then the stage says where it is, or which alt mails it to you. A rank your character has already trained costs nothing and isn't listed. A recipe to learn names up to two trainers on your side who teach it, the rank's trainers first; not every trainer of a rank teaches all its recipes.
- Each step says what to craft and about how many times, since yellow and green recipes don't always give a point. A net in green, such as "+37s back", is gold you end up with. Hover the net for the cost and money back, and its colour bar for the recipe's skill ranges.
- When buying for every craft at once would leave 2g or more of materials over on average, the step says how many to buy for first ("about 33× · 28 first": a count you'd need 3 times in 4), and the buy lines say there's more later. When those are used up, /reload: the step then lists what's left to buy.
- Materials your characters already have are used first, and the plan says who has them. One worth more sold than bought is the exception: the plan buys it and leaves yours to sell. An alt whose mail would save too little is left out by itself: less than 1g and less than a tenth of what the plan's steps cost, counting what buying its materials would cost, less the postage. Untick an alt in the side list to leave its materials out of this plan. It still crafts and disenchants for it.
- In a step's materials, click another way to get one (auction house, vendor or crafting it) to use it for the whole plan. Each button shows what the rest costs that way, a craft by whole batches, and a green outline marks the planner's pick. Crafting is offered only when the plan can use it: a craft with a cooldown, such as a transmute, only in a plan that uses cooldowns.
- Some vendors sell a material only a few at a time, so the plan doesn't count on them. The shopping list says which of those to buy if a vendor has them and which to avoid. What you buy is used once the addon sees it in your bags.
- Parts you craft for a step come before it, each with its own materials. In the step, › next to a part shows them too. The plan counts on you making a step's parts first. A part gets its own skill range only when every craft of it gives a point; otherwise it says whether it may give one. Parts that give no skill, such as bars you smelt, usually come once per rank, before the first step that needs them, so you make them in one go.
- Patterns, vendors and trainers link to Wowhead. A pattern shows the item it makes and links to the pattern.
- A pattern whose vendor asks for a reputation is used only when you're within one standing of it, and its line names what's still missing. Further away, the plan buys it only on the auction house.
- Patterns the trade camps sell for Merchant's Favor aren't bought with gold: a plan uses one only once you know its recipe or hold the pattern.
- A pattern one of your characters already has counts at what it would sell for, and the list says to take it from the bank, or which alt mails it, instead of buying it.
- **Skip this pattern** makes the plan again without it, and says first what that costs. **Skip** on a step does the same for any craft, even one you know, such as one that needs a workstation you can't reach. Skips can be undone.
- The side list starts with what's still to buy: materials, patterns, postage and trainer fees you haven't paid yet, and what steps bought in two batches buy later. When your crafter has less gold than that, a red coin shows what they have.
- Buy lists can be copied for TSM, Auctionator or as plain text.
- The price date under the heading turns orange once your prices are more than 3 days old: let the TSM desktop app sync.

## Saved plans

- Your plan is saved per character and profession, so you can buy first and craft later. Making new plans over it, or removing it, can be undone until the plan next changes.
- Its costs follow today's prices after every Refresh, with what you already have counted at what it would sell for. If a new plan would cost clearly less, the page says so.
- When prices change, a plan keeps how it gets each material. When another way would save at least 1g and a tenth of what you still have to buy, the plan says so and **Switch** changes it. A way you picked yourself stays.
- New plans, skips and suggested plans use the Working Overtime rank the addon read last. A part you could buy is crafted from materials you already have when that costs less.
- After a Refresh, steps below your skill and patterns you know tick themselves. A step you're partway through lists only the crafts and materials still needed from your skill; its cost stays the whole step's, as a finished step's does. A buy you ticked before the buyer's last save no longer counts, since the bags now show it: what's still missing shows unticked. For the auction house that waits until you've also opened the mailbox, where your buys arrive. A line to mail, craft, collect or take shows unticked again too when a newer save still needs it.
- A character with two primary professions only plans its own, plus Cooking and First Aid.
