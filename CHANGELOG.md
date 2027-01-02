# Changelog

Versions follow `vX.Y.Z` tags on `main`; the live site shows the current version in its header.

## v1.2.0 — 2027-01-02

- Weapons for the off hand show from the level your class can dual-wield: 10 for rogues, 20 for warriors and hunters.
- Rogues get one-handed axes.
- A second copy of the one-hander you wear can be an upgrade for your off hand, and so can a copy in your bags, bank or mail with a better random suffix than the one you wear.
- Skipping a dungeon also leaves out quests that send you into it later in their chain.
- Upgrades show what a vendor asks, and the gear page shows how old your prices are.
- Your gear plan keeps the second of two of the same weapon when you wear one, and one-handers and off hands you picked while you wear a two-hander they beat together.
- Your gear plan files an item under a vendor on your path when one there sells it for the same price, and says when a craft in it has no price yet.
- On the leveling path, filling empty levels with the zone before makes that zone longer, and the page says which zone goes when you make another one longer.
- A new profession plan aims for the end of the rank you have trained: 150 at skill 60 with Journeyman trained.
- Profession plans name the quest for Artisan Cooking and First Aid and who gives it, and patterns to buy on the auction house say so.
- A profession plan keeps its shopping list when there are no prices.
- Refresh and removing a craft keep your place when you use the keyboard.

## v1.1.2 — 2027-01-02

- When TradeSkillMaster's price file is empty, as it can be right after you update its addon, the pages and Settings say so and tell you to restart the TSM desktop app.
- Item scores that fall exactly between two tenths always round up, so a few change by 0.1.

## v1.1.1 — 2027-01-01

- Prices work again after the TradeSkillMaster update of 1 January (4.15.16), which moved its price file. Older versions of TradeSkillMaster keep working.
- Buy and enchant suggests gear to buy and enchant yourself more often: the trouble of buying the item and casting your own enchant on it counts once, not twice.

## v1.1.0 — 2026-12-29

- Settings → Characters has Hide instead of Remove: a hidden character stays out of your lists however often you log in to it, until you click Show.
- Buy and enchant finds cheap better gear for characters below level 20, where it used to show little more than the gear you had.
- Buy and enchant never suggests an enchant or a kit for grey gear.

## v1.0.1 — 2026-12-29

- Buy and enchant no longer plans leather past level 40 for hunters and Enhancement shamans, or mail for warriors and for Protection and Retribution paladins: from 40 on it plans the heavier armor they can wear then.
- A copy of a weapon, ring or trinket you have counts for one slot only, also in the character view and when Refresh tidies your gear plan.

## v1.0.0 — 2026-12-29

The first full release. What Upgradinator does:

- **Gear:** upgrades for every slot that you can get on your leveling path and within your budget, with stat weights from the Forever simulator and item effects counted, and a gear plan for each spec grouped by where to get each pick.
- **Buy and enchant:** what to buy on the auction house and which enchant, armor kit or scope to put on it, planned level by level up to 60 so you spend little.
- **Leveling path:** zone suggestions for your level and faction, with gaps between zones filled and finished zones dropped.
- **Professions:** "Sell to vendors" and "Use the auction house" plans to any skill, as a checklist per trainer rank, using your characters' materials, today's auction house prices and the money back for what you make.
- **Crafting:** every material of a craft, with what to buy, craft or take from your characters.
- The Upgradinator addon saves your characters; Questie and TradeSkillMaster are read from your WoW folder. Game data is refreshed twice a month.

New since the last version, with addon 1.0.0:

- An enchant or armor kit you put on gear you're wearing is saved at once, so the planner stops asking for it after your next /reload.
- Gear on its way by mail to another of your characters keeps its enchant and suffix.
- Two copies of the same weapon count as two, each with its own enchant or suffix, so each hand can get one.
- Gear that stops counting at some level, such as a wand for a leveling caster, is no longer planned past it.

## Before 1.0

Versions before 1.0 aren't listed here; each one is a git tag.
