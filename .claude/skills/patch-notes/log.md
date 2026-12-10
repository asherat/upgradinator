# Patch notes log

What the `patch-notes` skill has processed, newest first. A run starts after the newest date here, and doesn't ask again what an entry decided.

## Up to 2026-12-09

Sources: [WoW: Forever Hotfixes](https://worldofwarcraft.blizzard.com/news/24315281), entries of 1 to 9 December 2026 (earlier ones were in the data downloaded on 1 December); [World of Warcraft: Forever Raids Now Live!](https://worldofwarcraft.blizzard.com/news/24320506/world-of-warcraft-forever-raids-now-live), 9 December 2026. Game build 1.60.1.71346.

Done:
- Data refreshes (v0.145.5, v0.145.8): reputation recipes' lower crafting costs (192 recipes), station materials at 2g instead of 10g, Don Rodrigo's Band for every class, Magician's Cord for priests and warlocks, the SAF-T and cooking reagent fixes, the Expert Cooking and First Aid books.
- Stat weights from wowsims 362ce26 (v0.145.6): Feral cat and bear, Protection, both hunter presets and Enhancement. The others were unchanged.
- Item scan for 1.60.1.71346 (v0.145.10).

Decided:
- Stamina gives 15 health instead of 10, and outdoor enemies hit harder (1 December): no Questing change; the new tank weights count health.
- Don Julio's and Don Rodrigo's Band can't be worn together (1 December): no unique-equip rule for two rings.
- Onyxia's Lair needs the Drakefire Amulet (9 December): it counts from level 60 like every raid; a player without the amulet uses "Skip Onyxia's Lair".
- Not modelled, so nothing to do: enchant, heal and absorb values, world buffs, writs and reputation gains, pets, PvP, consumables, racials, fire resistance.

Waiting:
- The Barrow Deeps and Hyjal Summit (9 December) aren't in the game's dungeon finder table, so the planner doesn't know them as raids: loot from them would count from level 60 like a zone drop, without "Skip". Check after the next build.
- 191 recipes Battle.net already has cheaper aren't in the game files yet; `node tools/game-build-changes.ts` lists them until a build catches up.
