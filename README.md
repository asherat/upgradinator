# Upgradinator

A gear, leveling and crafting planner for World of Warcraft: Forever characters.

**Use it:** https://asherat.github.io/upgradinator/

![The gear page: your character, its upgrades, leveling path and gear plan](docs/images/screenshot-gear.png)

It runs in your browser, with no server and no account: a small addon saves your characters in game, and the planner reads them from your WoW folder.

## What it does

- **[Gear](docs/gear.md):** the best upgrade for every slot that you can actually get, and a plan of where to get each pick. Pick the zones you level in and a gold limit, and it keeps to both. **Buy and enchant** lists what to buy on the auction house and which enchant to put on it, so you don't change gear every level.
- **[Professions](docs/professions.md):** the cheapest way to level a profession, as a checklist per trainer rank, using your characters' materials and your auction house's prices.
- **[Crafting](docs/crafting.md):** everything a craft needs, and what to buy, craft or take from your characters.

## Setup

Open the planner in Chrome or Edge on your gaming PC. It ticks off each step as it finds it in your WoW folder.

1. Connect your `World of Warcraft` or `_forever_` folder.
2. Install the [Upgradinator addon from CurseForge](https://www.curseforge.com/wow/addons/upgradinator). The CurseForge app installs QuestieDB with it.
3. Log in with each character you want to plan and type /reload: WoW writes the addon's save only then, or when you log out. Visit your bank and mailbox so it sees what's in them.
4. After playing, /reload or log out, then switch back to the planner: it reads the new save by itself. **Refresh** does it by hand.

The planner also reads two addons if you have them. They don't need to be turned on.

- **[QuestieDB](https://www.curseforge.com/wow/addons/questiedb)** (Questie installs it too): where items drop, who sells them, and quests. Without it the planner misses drops, vendors and some quest rewards, and setup's addon step stays open.
- **[TradeSkillMaster](https://tradeskillmaster.com/)** with its desktop app: auction house prices. Without them there are no prices.

**Chrome says the folder "contains system files"?** The game is in `C:\Program Files (x86)`, which Chrome never lets a website open. Close WoW and Battle.net, move the `World of Warcraft` folder to a folder like `C:\Games`, then click **Locate the game** in Battle.net and pick the new folder.

A character you don't want in the planner, such as one you deleted in game, can be hidden in **Settings → Characters**.

## Privacy

- Your WoW files are read in the browser and never uploaded.
- Your settings stay in your browser. **Settings → Backup** saves them to a file.
- Icons and portraits load from Blizzard's servers (a portrait by your character's ID), and the site from GitHub Pages, which logs IP addresses.

## Credits

- Game data: Blizzard's Battle.net API, and the game's own files through [wago.tools](https://wago.tools).
- Items Forever hides from those, stat weights and how often procs trigger: the [wowsims/forever](https://github.com/wowsims/forever) simulator (MIT).
- Trainer recipe levels and fees, the trainers of each rank and recipe, vendors with limited stock, and some boss drops: [Wowhead](https://www.wowhead.com/forever).

## Development

Building, tests, game data and releases: [docs/development.md](docs/development.md).

## License

[MIT](LICENSE) for the code. The game data in `web/public/data` and the maps in `web/public/maps` belong to Blizzard Entertainment, except the parts from wowsims/forever (MIT). Upgradinator isn't affiliated with or endorsed by Blizzard.
