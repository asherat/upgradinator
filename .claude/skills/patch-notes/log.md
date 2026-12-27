# Patch notes log

What the `patch-notes` skill has processed, newest first. A run starts after the newest date here, and doesn't ask again what an entry decided.

## Stat weights of 2026-12-27

No new patch notes. Every preset compared with wowsims 98b4a38.

Done:
- Mages and warlocks have their own weights, measured in wowsims' Stat Weights tool. They used Balance's.
- Retribution (Unsealed Wrath) and Protection (Pre-BiS Balanced) follow wowsims' newer numbers. The others we use are the same as at 362ce26, apart from the hunters' weapon weights, which stay as decided.

## Data refresh of 2026-12-25 (v0.176.1)

No new patch notes. Game build 1.60.1.71619, which changed nothing the planner uses; our recipes match the game files.

Done:
- Hyjal Summit, The Barrow Deeps, Naxxramas and Scarlet Enclave are in our dungeon list from level 60, and their gear offers "Skip".
- The 8 cooking recipes and Formula: Enchant Bracer - Agility are no longer bind-on-pickup.
- Item scan for 1.60.1.71619 (4985 items): the 10 newly listed items are in the game; the same 280 as before aren't.

Decided:
- Item 227813, a material of Darkclaw Bisque, needs Honored with the Argent Dawn and has no name or price in our sources. The recipe is learned at 300, so no plan uses it, and the Crafting page shows the material without a price: nothing to do.

## Up to 2026-12-17

Sources: [WoW: Forever Hotfixes](https://worldofwarcraft.blizzard.com/news/24315281), entries of 14 to 17 December 2026. Game builds 1.60.1.71427 (14 December) and 1.60.1.71542 (18 December).

Done:
- Data refresh (v0.149.1, wowsims 50a41dd): the 26 alchemy recipes with fewer herbs, 4 of them with a Crystal Vial (11 December, in the game files since 1.60.1.71542); the raid gear raised on 14 December, such as Bough of the World Tree (item level 70) and Taldramir, the Whispering Wood (72); Hyjal Berries at 4 silver from vendors. Our recipes now match the game files.
- The 191 cheaper recipes came into the game files with 1.60.1.71427 and match our data.
- Stat weights: the wowsims presets we use are the same at 50a41dd as at fbf9bda; wowsims only added raid BiS weights for warriors.
- Item scan for 1.60.1.71542 (4698 items): Cloak of the Verdant Conclave, King's Covenant and Gloves of Stolen Divinity are in the game now; the Gilded Blademaster's set and the Rugged Totemic Backpack still aren't. All 73 reputation requirements match the item data.

Decided:
- Healing changes for Holy paladins, priests and Restoration shamans, Mortal Strike at 150% weapon damage and Fury's Enrage (15 December): the Pre-BiS weights in wowsims didn't change, so there's nothing to do.
- Not modelled, so nothing to do: twice the herbs per node and the bonus Black Lotus (prices follow through TSM), potion and food drop rates, raid and boss tuning, class fixes, Winter Veil hats and Revelers, snowballs, mounts, set bonuses, Darkmoon Card: Heroism, Tarnished Undermine Reals from the Shaper's Terrace, the Pants of Conviction requirement, quest and NPC fixes. Hyjal Berries from Hyjal bears and Deadwood furbolgs come through QuestieDB.

Waiting:
- The reward of "The Wild King Must Die" (15 December) isn't in Battle.net's data yet.

## Up to 2026-12-11

Sources: [WoW: Forever Hotfixes](https://worldofwarcraft.blizzard.com/news/24315281), entries of 10 and 11 December 2026. Game build 1.60.1.71346, the same as before.

Done:
- Data refresh (v0.146.2): 14 level 60 raid items from wowsims fbf9bda, such as Bough of the World Tree and Worldspine Maul, and the scan list for them. The stat weights at fbf9bda are the same as at 362ce26.

Decided:
- The Draconic Infused Emblem is unique-equipped (10 December): nothing to do, since paired slots never suggest one item twice.
- Not modelled, so nothing to do: absorb and Drain Life ranks, raid and boss tuning, Blackrock Spire bosses classed as elite, elixir and firewater durations, Malleable Essence of Nature no longer from disenchanting crafted raid items (the disenchant table is TSM's), the Damaged Undermine Supply Crate's contents (containers aren't sources), Warsong Gulch honor, quest fixes.

Waiting:
- 25 alchemy recipes need fewer herbs, and 4 of them a Crystal Vial instead of an Imbued Vial (11 December): neither Battle.net nor the game files have them yet. `node tools/game-build-changes.ts` lists them once a build has them, and the next refresh brings them in.
- The item scan for the new raid items: `/upscan` in game (the "Rescan the hidden items" issue is open).
- The Barrow Deeps and Hyjal Summit are still not in the game's dungeon finder table.
- The 191 recipes Battle.net already has cheaper are still not in the game files.

## Up to 2026-12-09

Sources: [WoW: Forever Hotfixes](https://worldofwarcraft.blizzard.com/news/24315281), entries of 1 to 9 December 2026 (earlier ones were in the data downloaded on 1 December); [World of Warcraft: Forever Raids Now Live!](https://worldofwarcraft.blizzard.com/news/24320506/world-of-warcraft-forever-raids-now-live), 9 December 2026. Game build 1.60.1.71346.

Done:
- Data refreshes (v0.145.5, v0.145.8): reputation recipes' lower crafting costs (192 recipes), station materials at 2g instead of 10g, Don Rodrigo's Band for every class, Magician's Cord for priests and warlocks, the SAF-T and cooking reagent fixes, the Expert Cooking and First Aid books.
- Stat weights from wowsims 362ce26 (v0.145.6): Feral cat and bear, Protection, both hunter presets and Enhancement. The others were unchanged.
- Item scan for 1.60.1.71346 (v0.145.10).

Decided:
- Stamina gives 15 health instead of 10, and outdoor enemies hit harder (1 December): no Questing change; the new tank weights count health.
- Don Julio's and Don Rodrigo's Band can't be worn together (1 December): since December 2026 the planner knows such groups from the game files (`item-limits.js`, rebuilt in every refresh).
- Onyxia's Lair needs the Drakefire Amulet (9 December): it counts from level 60 like every raid; a player without the amulet uses "Skip Onyxia's Lair".
- Not modelled, so nothing to do: enchant, heal and absorb values, world buffs, writs and reputation gains, pets, PvP, consumables, racials, fire resistance.

Waiting:
- The Barrow Deeps and Hyjal Summit (9 December) aren't in the game's dungeon finder table, so the planner doesn't know them as raids: loot from them would count from level 60 like a zone drop, without "Skip". Check after the next build.
- 191 recipes Battle.net already has cheaper aren't in the game files yet; `node tools/game-build-changes.ts` lists them until a build catches up.
