# Upgradinator: project guide

Read this before changing anything: what the planner is for, how it's built, and where its settled decisions are. The decisions for each area are in `docs/decisions/` (one page per area, listed under Settled decisions below): they are part of this guide, kept apart so each session reads only the areas it touches. Player docs are in `docs/` (one page per planner page, linked from `README.md`, which keeps only the overview, setup, privacy and credits); building and releasing is `docs/development.md`. Update the matching docs page with a feature change. Workflows that repeat are project skills in `.claude/skills/`: `finish-feature`, `release`, `real-data-check`, `why-not` and `patch-notes`. From 1.0 on, release history is in `CHANGELOG.md`.

## Intention

A gear, leveling and crafting planner for **WoW: Forever** characters. It answers "what should I go get next, and where?" based on your character, your leveling path and your gold.

It should work as well for a brand-new player as for an experienced one, so **simplicity beats configurability**:

- No stat-weight knobs. Weights come from spec presets plus one Questing / Dungeons choice. Questing halves expertise, caps hit at mobs your level (the hit cap, `docs/decisions/gear-page.md`), and on a PvP-ruleset character gives Stamina at least 60% of the main stat's weight. Dungeons use the presets as they are, with hit capped at a boss's.
- Specs are detected from talents: each talent group's top tree, plus any tree with at least half its points, so a split build can pick either. One selector picks the spec, plus cat/bear for feral druids.
- Every UI choice should make sense to a new player without reading docs.
- Suggestions must be things you can actually get: right faction and class, a known source, reputation within reach, quests not yet done that the character can take, crafts only when the recipe can be learned (bind-on-pickup ones only with the profession), and for quest rewards and drops a zone on your path (dungeons, vendors, the auction house and crafting count anywhere).

## Architecture

A static site built with Vite from `web/` (TypeScript + Vue 3), served by GitHub Pages. There is no server.

### The store (`state.ts`)

`state` is a Vue `reactive` object, so views redraw when what they read changes.

- `state.snapshots` is the character map every view reads, built from the addon saves by `applyAddonCharacters` (`addon.ts`). Change the saves through `rememberAddonCharacters`, which also keeps them in storage (`upgradinator.addonCharacters`), so a page shows your characters before Chrome grants the folder again (`restoreAddonCharacters`). A character in the settings without a save keeps its path and plans but isn't listed (`listedCharacters`).
- Game data and results (`questie`, `tsm`, `inventory`, `disenchant`, `addonCharacters`, `upgradeOptions`, `upgradesBySlot`) are `shallowRef`s: replace them whole, never edit them in place, so no proxies are built over the Questie database. Snapshots are `markRaw`ed per key for the same reason.
- Settings, characters (with their route and gear plans), `routeEditor` and the crafting list are deeply reactive: edit them in place. They follow other open tabs (`followOtherTabs`): a tab takes over what another saves, rebuilds its snapshots and stock (a character removed there leaves here too) and redraws, keeping its own selected character, price scope and crafting items (`reloadSettings`, `reloadCraftingList`).
- A computed only sees reactive reads. Never let one depend on localStorage or a module variable; pass it in (`vendorDiscountRate(rank)` takes the Bartering rank). Card computeds read `props.candidate`, a new object on every ranking, not the item, which stays the same object.
- Ranking runs in `render()` (`gear.ts`). Call it after any change to what counts; don't rely on reactivity to re-rank.
- **Caches clear themselves.** Lookups such as `itemById`, `sourcesForCharacter` and `marketUnitCost` are `keyedCache`s (`keyed-cache.ts`) that start over when any input changes: data objects by identity, plus the character, gold limit, skipped dungeons or Bartering rank they read. A new cache lists every input it reads and gets a test that it follows a changed input. Tests that change a snapshot in place call `resetSourceCaches`.

### Pages

All code is in `web/src/`; the page entries are `main.ts` (gear), `crafting.ts` and `professions.ts`. `web/public/` holds what Vite copies as-is: `style.css`, the tab icon (`icon.svg`, the pin of `docs/images/logo.svg` without its path, which blurs at 16 pixels) and the data scripts (`game-rules.js`, `zone-guide.js`, `boss-drops.js`, `data/*.js`, maps), loaded as plain tags before the entry; Vite's "can't be bundled" warnings for them are expected. Each page body mounts on a `display: contents` wrapper so the page grid stays as it was. `tests/pages.test.ts` checks that each page's script tags set every `window` global its code reads, apart from a short list of data only another page's code uses, and that the tool pages bundle neither `upgrades.ts` nor the gear card (`ui/upgrade-card.ts`); tooltip lines and stat labels they share are in `ui/tooltip.ts`.

### Where data comes from

- **Characters come only from the Upgradinator addon**, read from the WoW folder. The site never calls the Battle.net API, so players need no developer account; only `data/build.py` does, with the maintainer's key in the repository secrets.
- The portrait is the armory's render, `render.worldofwarcraft.com/forever-eu/character/<realm>/<id % 256>/<id>-main-raw.png`, where the addon's GUID is `Player-<realm>-<id in hex>` (`portraitUrl`; `forever-eu` or `forever-us` makes no difference). The path without the realm still answers, but with renders that stopped updating in December 2026. A character the armory hasn't drawn gets its class icon in a ring of its class colour (`ui/portrait.ts`).
- **Local WoW files** are read through the File System Access API from a picked `World of Warcraft` or `_forever_` folder whose handle is kept in IndexedDB. Files are read, never uploaded. Chrome blocks Program Files and everything in it for every website (`kBlockAllChildren`), and the page only sees a cancelled picker, so setup and Settings → WoW folder show `ProgramFilesHint.vue`: move the game, then Battle.net's Locate the game. `<input webkitdirectory>` isn't blocked, but it would need picking `WTF` and `AddOns` on every visit; an option if more players ask.
  - Questie (`QuestieDB_Forever.toc`, base64 CBOR records, plus `support/Forever/Zones/dungeons.lua`): item sources, quests and dungeon entrances. A record that can't be decoded, or misses a chunk, counts as missing (`decodedRecord`), so one bad record never drops the rest.
  - TradeSkillMaster: prices (`TradeSkillMaster_AppHelper/AppData.lua`, base-32 copper; only the sets of the character's own ruleset and faction) and the disenchant table. The inventory (bags, bank, mailbox) comes only from the companion addon (`addonInventory`), with mail a character sent counted in the receiver's mailbox until the receiver next opens it. TSM's own saved inventory isn't read.
- **The wowsims/forever item database** (`assets/database/db.json`, MIT) fills in items Forever hides from Battle.net and the game files: `build.py` adds the phase 1 gear it has that Battle.net doesn't, marked `fromSimulator`. Icons load from Blizzard's icon server by name, or by file ID for `unknown_<id>` names (`iconUrlForItem`); a failed image becomes the question mark (`ItemIcon`, `unknownIconUrl`). No icons come from Wowhead.
- **Wowhead**, credited in the README and every page's footer, is used for four things only:
  - recipe facts: where orange starts (where Wowhead gives none, the recipe's learn level), trainer fees, which recipes no trainer teaches, which trainers teach each rank (the rank spell's "Taught by" list; titles don't tell: an "Expert Engineer" teaches only Journeyman), and which teach each recipe (each rank trainer's "Teaches" list, plus the recipe's own "Taught by" list for a trainer recipe none of them teaches; a city Expert trainer teaches recipes only up to about 200). `tools/read-wowhead-recipes.ts` saves them in `data/wowhead-recipes.json`, and `tools/build-recipe-levels.ts` combines them with the game files in every refresh, so new patterns count at once. Yellow and grey come from the game files (a Battle.net recipe ID is a `SkillLineAbility` ID), green is halfway between, `AcquireMethod` 1 recipes come with the profession at 1, and a pattern's recipe is learned at the pattern's `ItemSparse.RequiredSkillRank`, even above yellow, as the game enforces. The reader refuses to save when more than 5% of recipes disagree with the game files on yellow or grey; a refresh only warns;
  - which vendors sell an item only in limited stock (`tools/build-vendor-stock.ts`);
  - which boss drops an item QuestieDB names no creature for (`boss-drops.js`, looked up by hand on the boss's Forever page: the count must be Forever's, not marked "Classic Era");
  - links to `https://www.wowhead.com/forever/{item|quest|npc}=ID`.

  Wowhead's terms forbid scripted page reading, so both readers run by hand (`docs/decisions/data-rebuilds.md`). That was chosen over asking Wowhead or scanning trainers in game (the game files' `MinSkillLineRank` is 1 for nearly every recipe).

### Files

| File | Role |
|---|---|
| `web/index.html`, `main.ts`, `gear.ts` | Gear page. `render()` ranks every slot (`rankEverySlot`) into `state.upgradeOptions` and `state.upgradesBySlot`, each slot with its picks; the page hands the folder reader its price scope and Questie IDs (`selectedPlayerScope`, `gearQuestieItemIds`) through `useFolderScope` |
| `addon.ts` | Reads `UpgradinatorDB`, keeping each character's newest save across accounts (`charactersFromSaves`, `parseAddonSave`, `parseItemLink`) and turns a save into a snapshot (`addonSnapshot`): professions and perks by skill line and node ID (`professionOfSkillLine` in `skill-lines.ts`, `PERKS_BY_NODE`), so any client language works (an unmapped ID keeps the saved name); talent columns through `talentTreeOrder` and `detectTalentSpecs`; reputation tier = reaction − 1; worn items the catalog lacks from the addon's `equipmentDetails` while its link matches. Also `applyAddonCharacters`, `addonInventory`, `NEWEST_ADDON_VERSION` |
| `scoring.ts` | Specs, weights, item scores, random-suffix variants, proficiencies, slot baselines |
| `sources.ts` | Where an item comes from: quest, reputation, trash, container and skipped-dungeon rules, prices, gold limit |
| `craft-learning.ts` | The ways a gear craft's recipe can be learned that need only recipe data: a trainer, a pattern a gold vendor sells or the auction house lists now, a trade-camp pattern for Merchant's Favor (`favor-items.js`). `sources.ts` adds the character's own ways and picks the first within reach (`craftAccess`) |
| `upgrades.ts` | Ranking per slot and of every slot (`rankEverySlot`), the reason an item isn't ranked (`candidateVerdict`, `Rejection`), route availability, quicker option, ring/trinket and weapon pairing |
| `plan-placement.ts`, `plan-pruning.ts`, `dungeon-places.ts` | Gear plan rules that need no page: where a pick is filed (`placement`, taking the folder data), what Refresh keeps, moves or drops (`prunePlans`, the pick helpers), and a dungeon's entrance and zone from Questie and the zone guide (`dungeonEntranceIn`, `dungeonZoneIn`). `ui/gear-plan.ts` stores the plan and builds its view on top of them |
| `route.ts`, `dungeon-quests.ts` | Leveling path: zone and dungeon suggestions, legs, gaps, empty levels, dungeons by area and the parts of a split instance (`dungeonPartsForArea`, `dungeonOfSource`, `questParts`), saved instance names renamed to parts (`renameSplitDungeons`); the quests to pick up before a dungeon on the path |
| `questie.ts` | CBOR decoder and Questie lookups. A record whose keys are exactly 1..n is packed as a list; `asKeyedTable` reads it as fields 1..n. A creature or object is pinned at its most central spawn (`centralSpawn`), since spawn lists are sorted by x. A quest's objective and giver spawns: `questSpawnSets`. A quest's requirements: the quests it is exclusive to, its profession skill (by skill line) and its reputation standing (points from Neutral as a tier) |
| `tsm.ts`, `lua.ts`, `wow-folder.ts`, `folder-data.ts` | TSM parsers; Lua table reader; folder handle, permission, `Interface/AddOns` and saved variables; reading the folder into the store, what state each source is in (`sourceStatus`: found, missing, couldn't be read, or no prices for this auction house), and forgetting all of it (`forgetFolderData`) |
| `prices.ts` | Item links, icons, prices, vendor offers, money text |
| `crafting-plan.ts` | Crafting planner: offers, cheapest recipe (depth and cycle guard), stock from your characters (crafter first), plan trees, totals. Prices, vendors, faction, Bartering and the characters whose bags count come in as a `Supply` (`ui/price-scope.ts`: `currentSupply()` for the crafting page, `planSupply()` for profession plans) |
| `profession-recipes.ts`, `profession-tools.ts` | Recipe facts: levels and colours, skill ranks, skill-up chance, Working Overtime, trainer fees and how a recipe is learned (`learnCost`); tool categories, which a recipe still needs and their cost |
| `profession-candidates.ts`, `profession-bundles.ts` | What each learnable recipe costs at a skill (material prices through own crafts); what one skill point costs with it (`bundleAt`: worked out once per recipe and skill, and redone only when an item it uses or makes changes, `useBundle`), the best recipe per point and the leftover-point crafts |
| `profession-guide.ts`, `profession-patterns.ts` | Profession leveling planner: steps, lessons, materials, the plan variants and which one is chosen (`buildGuide`, `levelingCosts`; the variants share one set of priced recipes, `planBasis`); leaving out patterns that don't pay and what skipping each costs (`buildGuideCheckingPatterns`) |
| `profession-step-materials.ts` | A plan's steps through the crafting planner, stock carried from step to step (`planStepMaterials`) |
| `profession-batches.ts` | Whether an unsure step is bought in two batches and how many crafts the first covers (`firstBatch`, from the spread of crafts it may need, `craftsDistribution`) |
| `profession-plan.ts`, `profession-stages.ts` | A saved plan's steps (`planSteps`): components split off, same-recipe steps merged; stages at today's prices (`planStages`, `remainingNetCost`). Takes a `CrafterContext` |
| `profession-material-tree.ts`, `profession-tallies.ts` | Material trees and their ways to get each part; who sends, crafts and buys (`CharacterTally`), postage |
| `money-back.ts` | What a craft is worth back (`moneyBackOf`, `moneyBackForCount`) |
| `state.ts`, `settings.ts`, `dates.ts`, `types.ts`, `legacy.ts`, `keyed-cache.ts` | The store and storage; checking imported settings (a broken path, plan or profession plan is dropped, not the file; a repeated character counts once); dates shown to the player; shared types; types of the `window` data globals and `exposeForDebugging` (devtools and Playwright only); self-clearing caches |
| `tool-page.ts`, `crafting.ts`, `professions.ts` | The two tool pages and their shared start; page logic in `ui/crafting-page.ts`, `ui/profession-page.ts` and the other `ui/profession-*.ts` |
| `components/*.vue`, `ui/*.ts` | Components, and the views, rows and page actions behind them; hover maps and where a source is on them (`ui/map-popover.ts`). The gear page roots are `GearPage` and `TopBarControls`, the tool pages' their page and `FolderTopControls`; every page also mounts `SettingsDialog` and `AddonNotice`. Actions redraw through the page's own callback (`usePageRedraw` and `redrawPage` in `ui/page-redraw.ts`), never by importing a page. Connect, Refresh, Allow and Disconnect are one core on every page (`ui/folder-actions.ts`); the gear page passes in its Refresh step (pruning, its messages) and that it shows setup (`useFolderPage`) |
| `web/public/zone-guide.js`, `game-rules.js`, `boss-drops.js` | Hand-maintained: zone tiers, notes, level ranges and dungeons, and dungeon tiers, notes and end levels (`dungeonGuide`); slots, proficiencies, spec presets, the trade-camp vendors (`favorVendorIds`); boss drops QuestieDB lacks, each confirmed in Forever |
| `web/public/data/*.js`, `maps/*.jpg` | Generated. Don't edit by hand |
| `data/build.py` | Crawls the Battle.net API, wago.tools and the wowsims database and writes the items, recipes, tools, zones, maps, dungeons (with the hand list of each part's creatures and objects, `DUNGEON_PARTS`), reputations and elite quests |
| `tools/build-*.ts` | The other builders: recipe levels and training costs, NPC zones, items that can't be had yet, vendor reputations, item effects, craft products, stack sizes, vendor stock, maps, the scanner's list, the companion addon's recipe spell list, the race bits, the item sets. `tools/read-wowhead-recipes.ts` reads Wowhead's recipe facts and rank and recipe trainers for the recipe levels. `tools/wago.ts` and `tools/wowsims.ts` download and cache; `tools/wowhead.ts` reads and caches one Wowhead list per page (browser, retries, 30-day cache); `tools/public-data.ts` reads and writes `web/public/data` globals |
| `tools/git-guard.ts`, `.githooks/` | The git-flow guard behind the hooks (`commitProblems`, `pushProblems`) and the release lock (`takeLock`, `releaseLock`) |
| `tools/game-build-changes.ts` | Lists the recipes and items the newest Forever build changed in the game files, and where our recipes' reagents, yellow or grey differ from them (`patch-notes` skill) |
| `tools/check-addon-interface.ts`, `add-data-refresh-changelog.py`, `upload_addon.py`, `github-output.ts` | Workflow steps: the addon's `## Interface` against Forever's build, the CHANGELOG entry of a data refresh or addon update (from 1.0), the CurseForge upload (the `addon-v` tag must match the addon's version; the refresh names the tag it will push in `ADDON_TAG`); step outputs |
| `tools/check-recipe-spells-due.ts` | Whether the addon's `RecipeSpells.lua` lacks or holds recipes the game files and `recipes.js` don't (prints nothing and exits 0 when it matches; `patch-notes` skill) |
| `tools/read-favor-vendors.ts`, `saved-variables.ts` | Reads the probe's trade-camp vendor readings (never printing the account folder) and writes `favor-items.js`: each item's Merchant's Favor price and the camp standing it needs; the newest save of an addon across accounts |
| `tools/check-item-scan.ts`, `check-item-scan-due.ts` | Reads the scanner's save (never printing the account folder) and writes `item-scan.js` and the scanned IDs (`data/scanned-items.json`), nothing while listed items weren't scanned; whether a rescan is due: a newer Forever build, or listed items not in `scanned-items.json` |
| `tools/review-profession-plans.ts`, `capture-pages.ts`, `why-not-suggested.ts`, `local-wow-folder.ts` | Real-data tools (`real-data-check` and `why-not` skills; the page captures use the made-up `capture-save.lua`) and the WoW folder handle and data scripts they share. The capture tool and the release check share `tests/release/site.ts` (server, folder seeding with the app's own handle store names) |
| `addons/Upgradinator/` | The companion addon, the only source of character data |
| `addons/UpgradinatorScanner/` | Dev-only: `/upscan` asks the game whether hidden items are in the game yet and their reputation requirements. Kept installed; copy it again after `ScanList.lua` or its `.toc` changes |
| `addons/UpgradinatorProbe/` | Dev-only: checks what the client lets addons read, and reads the vendor windows it opens. Installed only while a check runs |

## Settled decisions (don't reopen without a reason)

- **The project is called Upgradinator** (2026-12-03; another Forever addon on CurseForge has the old working name). The addon was never released under the old name, so players never see it and nothing reads old saves: don't mention it in anything players read. Internal names are Upgradinator too: the `upgradinator.*` storage keys, the `upgradinatorFiles` folder handle store and the dev addons `UpgradinatorScanner` and `UpgradinatorProbe`. Only the local project folder keeps the old name. Renaming a storage key or the handle store loses every player's saved settings or folder access.

The decisions for each area are pages of this guide. **Read the page for an area before changing or reviewing code in it**, check a diff against it in a code review, and update it with the change:

| Area | Page | The rules most often at stake |
|---|---|---|
| Where facts come from | [docs/decisions/data.md](docs/decisions/data.md) | One source per fact, in order: Blizzard, the player's own addons, our addons, external databases only for what nothing above has. No QuestieDB or TSM data in the repo. Hosted on GitHub Pages only |
| Prices, vendors, Bartering | [docs/decisions/prices-and-buying.md](docs/decisions/prices-and-buying.md) | One price everywhere, from the character's own auction house; never another auction house or a region average |
| Gear page | [docs/decisions/gear-page.md](docs/decisions/gear-page.md) | Only what you can get; the 5% and 2.5% bars; one weapon style; the hit cap; weights from wowsims/forever; what a row shows |
| Gear plan and leveling path | [docs/decisions/gear-plan-and-path.md](docs/decisions/gear-plan-and-path.md) | A pick is never removed by itself; where the plan files a pick; what Refresh prunes; the dungeon path |
| Crafting page | [docs/decisions/crafting-page.md](docs/decisions/crafting-page.md) | No tie to the gear page; the crafter; materials shared down the list |
| Profession plans | [docs/decisions/profession-plans.md](docs/decisions/profession-plans.md) | Two tabs; a saved plan never changes by itself but is priced today; stock costs what it would sell for; extra spending must save a third of it |
| Companion addon | [docs/decisions/companion-addon.md](docs/decisions/companion-addon.md) | What the client lets addons read; nothing can be read at logout; check event timing in game with the probe before changing it |
| Data rebuilds | [docs/decisions/data-rebuilds.md](docs/decisions/data-rebuilds.md) | The builders in order; the refresh workflow's jobs; what is rebuilt by hand and when |

## Structure

SOLID, translated to functional TypeScript + Vue (no classes, no DI container):

- **One job per module and per function.** Logic modules (`scoring`, `sources`, `upgrades`, `route`, `crafting-plan`, the `profession-*` modules) are typed and DOM-free. `ui/*.ts` turns their results into view rows and holds page actions. Components bind a view to markup: one `view` computed calling one `…View` function in `ui/`, plus a second only for a part a click changes, so the costly part isn't redone (the two tool pages: one per page area, at most four). A function doing several jobs is split into named steps.
- **Dependencies point down.** Logic never imports `ui/` or a page; a page never imports another page's module (shared pieces get their own module); lower code triggers higher code through callbacks. No import cycles, except that `types.ts` and `legacy.ts` may import types from the modules that define them: type imports leave no code.
- **Logic reads no `state`**: it takes what it needs as arguments (`FolderData`, `Supply`, `CrafterContext`, the character, the snapshot). Only `addon` and `folder-data` fill the store. Generated data is still read from `window` globals (`FOREVER_RECIPES`, `GAME_RULES`, …), and tests set them (`resetPlanner`): kept on purpose, since importing them would change `build.py`, the builders and the refresh workflow, and tests couldn't swap the item list. Questie and TSM readers are imported, never read from `window`.
- **One answer to each question**: `snapshotOf`, `professionOf`, `knowsRecipe` in `state.ts`.
- **Closed sets of strings are union types** (`SourceType`, `PlanMode`, `RecipeColor`).
- **Exports are the module's interface**; knip keeps unused ones out. A name used only by tests stays exported.

`tests/structure.test.ts` holds these rules: logic imports no view or component and no `state`, views import no components, the two tool pages' views stay apart, no import cycles, no watchers, no `innerHTML`. Keep each import on one line so it can read it.

A refactor must not change anything a player sees: compare the built site with the built `develop` on the same inputs and get 0 differences.

## Code conventions

- Plain named `function` declarations. No arrow functions, no ternaries, no anonymous callbacks; give callbacks names. No code comments.
- Build DOM with `createElement` and `textContent`, never `innerHTML` with data.
- English identifiers, descriptive names, no abbreviations.
- Guard only against real data gaps, such as Questie or TSM not being connected.
- Tools and tests are TypeScript too (except the Python data builder and CurseForge upload), run by Node directly (`node tools/x.ts`; the package is `"type": "module"`). `tsconfig.node.json` type-checks tools and logic tests, and `tsconfig.json` the component tests against the components' real props, both in `npm run typecheck` and `npm run build`. Test fixtures are typed: builders fill required fields (`tests/helpers/fixtures.ts`), with `as` casts only for deliberately partial outside data.
- `npm run lint` runs ESLint (named functions, no ternaries in `web/src`, `tools` and `tests/**/*.ts`) and knip (unused files, exports, types, dependencies). Knip can't see names reached only through `exposeForDebugging`.
- Type sizes come from the scale in `:root` (`--text-xs` … `--text-h1`), never a raw `font-size`. Text colours are variables in `:root` too and reach a contrast of 4.5 on all three backgrounds in both themes (`tests/style.test.ts`). Dates shown to the player go through `shortDateTime`.
- **Say a thing once.** A tool page starts with an `h1` and one muted line; longer explanations go behind a `<details>`.
- Only a failed read is a folder error (`readWowFolder(…).then(redraw, reportFolderError)`, never `.then(redraw).catch(…)`). Anything else that throws goes to one handler (`ui/page-errors.ts`: `watchPageErrors` for the window, `createPageApp` for every Vue app), which says "Something went wrong (…)" in the status bar.
- Status messages (`setStatus`) show in the top bar, between the page links and the buttons, so nothing above a page's heading takes space while empty; the addon notice collapses when there is none.
- **Every page ends with the same footer**: Blizzard's API and the game files through wago.tools as data sources, Wowhead for recipe levels, trainer fees, rank and recipe trainers, vendor stock and some boss drops, trademarks and no affiliation, "Report a problem" (the repository's new-issue page, asking for the version, page, class and level), a Privacy `<details>` and a Licences `<details>` with the wowsims MIT notice and a link to `licences.txt`, which the build writes with the licences of the packages it bundles (Vue). Blizzard's API terms require the attribution and a privacy policy in the app itself; MIT requires its notice in every copy of the item database, weights and packages we ship. Credits (footer and README) name only those data sources; hand-made choices such as zone level ranges, tiers and notes get none.
- Plain data `<script>` and stylesheet URLs carry `?build=__BUILD__`; the deploy stamps `__BUILD__` and `__VERSION__` into `dist/*.html`.
- Vue: the same naming and no-comments rules; logic in computeds or functions, not templates; no watchers.
- Dependencies are pinned to the newest versions. TypeScript stays on 6.x while vue-tsc needs its JavaScript API.
- WoW files use CRLF. Test every reader against a CRLF fixture.
- **The repo is public**: no personal details, account folder names or backstory. Tests and docs use made-up character names. Workflows and tools never open issues or post comments; a reminder for the maintainer comes from a skill run locally.

## Tests and verification

- **Check changes with tests that mock what they need, not in a browser.** Put the expectation in a unit or component test, then run typecheck, lint and tests. Don't start the dev server or take screenshots while developing.
- `npm test` runs `node:test` on `tests/*.test.ts`, which import the modules they test directly (only erasable syntax, `.ts` imports). `tests/helpers/globals.ts` sets up `window`, `localStorage` and the plain data scripts; `tests/helpers/realm.ts` imports it first, and its `resetPlanner` resets state, caches and `FOREVER_ITEMS`. Data globals are set as `window.FOREVER_…`. `tests/helpers/cbor.ts` builds Questie fixtures.
- Then the component tests (`tests/components/*.test.ts`): Vitest, Vue Test Utils and happy-dom. Mount one component with plain props, stub what it doesn't need, set the globals it reads, check markup, classes, attributes and events. A UI change gets its expectation here.
- The addons' Lua runs in `wasmoon` against a fake WoW client (`tests/helpers/wow.ts`: events, timers, chat, slash commands, item loading, `savedVariablesText`), and the companion addon's save is read back with `parseAddonSave`. What the real client returns still needs the probe.
- `python -I -m unittest discover -s tests -p "test_*.py"` tests the data builder and the CurseForge upload.
- **Release check** (`npm run test:release`, after `npm run build`): serves `dist/`, writes a made-up WoW folder into Chrome's private file system (`tests/release/fixtures.ts`), and checks that each page works with no errors or missing files. It also plays setup in ten orders and folder choices with a mocked folder picker (`tests/release/setup-flows.ts`): folder or addons first, a wrong, `_retail_` or AddOns folder, the game beside the browser, a reload mid-setup. A failure stops the deploy.
- The project runs on Node 26 with npm 11. All of the above run in CI before every deploy.
- **Releases run the `real-data-check` skill** (the `release` skill says when), and the plan text is read too. A layout change also gets one look in the browser.

## Branches and releases

- **Features and releases are separate (git-flow).** A finished feature goes into `develop` with the `finish-feature` skill (cheap checks and a code review; nothing goes live). The `release` skill puts everything waiting on `develop` live at once, with the expensive checks run once on its `release/X.Y.Z` branch, when the user says so or agrees after a feature finishes with no other session working. `main` always stays inside `develop`: releases and hotfixes merge it back. Pushing `main` publishes the site. Never release while the data refresh is releasing: the two once raced for the same version.
- **A new addon version** changes `## Version` in the `.toc`, `ADDON_VERSION` in the Lua and `NEWEST_ADDON_VERSION` together. A tag `addon-vX.Y.Z` uploads it to CurseForge (`addon-upload.yml`, `tools/upload_addon.py`: project ID from the `.toc`'s `X-Curse-Project-ID`, game version from `## Interface`, secret `CF_API_KEY`), pushed on the release branch before its merges, so the site never asks players for a version CurseForge doesn't have yet (the `release` skill). `addon-v*` and `refresh-*` tags never match the `v*` version lookups.
- **Sessions run side by side**, each in its own worktree on `feature/<name>` from `origin/develop`. The main folder stays on a clean `develop`, where features and releases merge one at a time under the release lock. The `finish-feature` and `release` skills hold the steps, and the hooks in `.githooks/` (`tools/git-guard.ts`; `core.hooksPath` is the main folder's `.githooks`) refuse anything else on `develop` and `main`. Never bypass them. CI sets no hooks, so the refresh's own pushes aren't checked.
- **GitHub's API is used without signing in**: 60 requests an hour, shared by every session on the PC. Ask it once per step, never in a polling loop. Check whether a version is live on the site itself, which costs no requests.
- Commit subjects are lowercase, third-person verb ("adds …", "fixes …"), with no body.
- Before 1.0, `CHANGELOG.md` holds only a short "Before 1.0" section and releases get no entry. From 1.0 on, every release adds one (the `release` skill; the data refresh writes its own).
