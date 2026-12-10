# Development

[Back to the README](../README.md)

Design decisions and code conventions are in [CLAUDE.md](../CLAUDE.md); release notes will be in [CHANGELOG.md](../CHANGELOG.md) from 1.0 on.

## Running it locally

The site is built with Vite from `web/`: TypeScript and Vue in `web/src/`, generated data and styles in `web/public/`.

```
npm install
npm run dev
```

`npm run build` writes the site to `dist/`, and `npm run typecheck` checks the TypeScript.

## Tests

```
npm test
python -m unittest discover -s tests -p "test_*.py"
```

- `npm test` runs the logic tests (`tests/*.test.ts`, Node's test runner, including the addons' Lua run against a fake WoW client) and then the component tests (`tests/components/*.test.ts`, Vitest with Vue Test Utils and a fake DOM). Changes are checked with these, not by looking at the pages.
- `npm run test:release`, after `npm run build`, opens the built site in Chrome with a made-up WoW folder and checks that the three pages work. Every deploy runs it, and a failure stops the deploy.
- `node tools/review-profession-plans.ts "<WoW folder>"` makes the Easy and Profit plan of every character's crafting professions (to the next rank and to 300) from your real WoW folder, writes the Professions page's text for all of them to a file in your temp folder, and lists anything that reads wrong: a note repeating itself, a line or material shown twice, or "undefined" in the text. Run it, and read the file, before releasing a change to what the plans or the page say.
- `node tools/capture-pages.ts "<WoW folder>" <base site> <branch site>` serves two builds (for example `develop`'s and your branch's `dist/`), loads a made-up level 30 druid (`tools/capture-save.lua`) with QuestieDB and TSM read from your WoW folder, and saves nine states of the three pages as HTML in your temp folder, saying which differ between the builds. Nothing it reads from your WoW folder is copied into the repository.
- `node tools/why-not-suggested.ts "<WoW folder>" <item ID or name> [class or character name]` explains, rule by rule, why the gear page does or doesn't suggest an item for your characters. Your leveling path and other page settings live in the browser, so it assumes the defaults.
- Claude Code sessions run these through the project skills in `.claude/skills/` (`real-data-check`, `why-not`, `patch-notes`), and release with the `release` skill.

## Game data

Game data in `web/public/data/` is generated. Don't edit it by hand.

- The **Refresh game data** workflow rebuilds it on the 1st and 15th of each month (or from the Actions tab): `data/build.py` with a Battle.net API client from the repository secrets `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`, plus the stack sizes, the recipe levels and the scanner's item list. When something changed it tests, releases and publishes by itself. Pushing a tag named `refresh-<anything>` also starts it (the workflow deletes the tag again). The download, the rebuild and the release are separate jobs: if the release fails, fix the cause and use **Re-run failed jobs** on that run, which reuses the data already built.
- To run `data/build.py` locally, put the same two lines in `~/.config/blizzard-api.env` (`BLIZZARD_CLIENT_ID=…`, `BLIZZARD_CLIENT_SECRET=…`). Downloads are cached in `data/cache/`, which isn't committed. A Battle.net answer is used again for 2 days, enough to re-run a failed rebuild, so each refresh downloads everything again (under an hour).
- The hover maps in `web/public/maps/` come from the game's map tiles: `node tools/build-maps.ts`, after `data/build.py`. Each map is a 560 px JPEG of about 50 KB.
- What Wowhead says about recipes (where orange starts, trainer fees, which recipes trainers teach, which trainers teach each rank) and vendor stock limits are read by hand when Forever changes its professions or vendors: `node tools/read-wowhead-recipes.ts` saves the recipe facts in `data/wowhead-recipes.json` and rebuilds the recipe levels; `node tools/build-vendor-stock.ts` rebuilds the stock limits. The refresh combines the saved recipe facts with the game files every time, so new patterns count at once.
- `node tools/game-build-changes.ts [old build] [new build]` lists the recipes and items a Forever build changed in the game files (by default the newest build against the one before it), and where our recipes' reagents, yellow or grey differ from the newest build. Use it with a patch's notes to see what is out and what the next refresh will bring.
- Items Forever hides are checked in game with the developer addon in `addons/ForeverPlannerScanner/` (`/fpscan`), then `node tools/check-item-scan.ts "<WoW folder>"`. Each refresh ends by checking the last scan against Forever's newest build and the scanner's item list (`node tools/check-item-scan-due.ts`). When it's out of date, the refresh opens a "Rescan the hidden items" issue saying why. The first refresh after a scan that is current closes it. `check-item-scan.ts` writes nothing while listed items weren't scanned.
- A new version of the Upgradinator addon changes three places together: `## Version` in its `.toc`, `ADDON_VERSION` in its Lua and `NEWEST_ADDON_VERSION` in `web/src/addon.ts` (a test fails if they differ). The site then tells players with an older addon to update it.
- To publish an addon version on CurseForge, release the site as usual, then tag the same commit `addon-vX.Y.Z` with the addon's version and push the tag. The "Upload addon to CurseForge" workflow zips `addons/Upgradinator`, finds the game version from the `.toc`'s `## Interface` (16001 is 1.60.1) and uploads it as a release, with QuestieDB as a required and TradeSkillMaster as an optional dependency. It needs a CurseForge API token in the repository secret `CF_API_KEY`.
- When Forever patches, WoW marks the addon "Out of date" until its `## Interface` matches the game. The **Refresh game data** workflow checks this twice a month: it sets the new number, raises the addon's version, runs every test and, if they pass, releases the site and uploads the addon to CurseForge by itself. If a test fails, that job shows red and nothing is released. Check a new version once in game, since the tests use a fake WoW client.

CLAUDE.md's "Data rebuilds" section has every step and its order.

## Branches and releases

git-flow: work happens on `feature/*`, which merges into `develop`. A release merges into `main` with a `vX.Y.Z` tag; every push to `main` publishes the site through GitHub Pages, and the version shows in the page header.
