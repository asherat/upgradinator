# Development

[Back to the README](../README.md)

Code conventions and the architecture are in [CLAUDE.md](../CLAUDE.md), the design decisions and every data step in [docs/decisions/](decisions/); release notes are in [CHANGELOG.md](../CHANGELOG.md).

## Running it locally

The site is built with Vite from `web/`: TypeScript and Vue in `web/src/`; styles, the tab icon, hand-kept game rules and generated data in `web/public/`. It needs Node 26.

```
npm ci --ignore-scripts
npm run dev
```

`npm run build` writes the site to `dist/`, `npm run typecheck` checks the TypeScript and `npm run lint` runs ESLint and knip.

## Tests

```
npm test
python -m unittest discover -s tests -p "test_*.py"
```

- `npm test` runs the logic tests (`tests/*.test.ts`, Node's test runner, including the addons' Lua run against a fake WoW client) and then the component tests (`tests/components/*.test.ts`, Vitest). Changes are checked with these, not by looking at the pages. The Python tests cover the data builder and the CurseForge upload.
- `npm run test:release`, after `npm run build`, opens the built site in Chrome with a made-up WoW folder and checks that the three pages and setup work. Every deploy runs it, and a failure stops the deploy.

Three tools read your real WoW folder (`<WoW folder>` is the `_forever_` folder) and write only to your temp folder:

- `node tools/review-profession-plans.ts "<WoW folder>"` writes both profession plans of every character as the page shows them, and lists anything that reads wrong.
- `node tools/capture-pages.ts "<WoW folder>" <base site> <branch site>` saves ten page states of two builds as HTML and says which differ.
- `node tools/why-not-suggested.ts "<WoW folder>" <item ID or name> [class or character name]` explains why the gear page does or doesn't suggest an item.

Claude Code runs them through the project skills in `.claude/skills/` (`real-data-check`, `why-not`), finishes features into `develop` with the `finish-feature` skill and releases with the `release` skill.

`node tools/take-screenshots.ts "<WoW folder>" <version> [portrait.png] [race]` retakes the four screenshots in `docs/images` from the built site, with a made-up character. They are uploaded to the CurseForge page by hand.

## Game data

Game data in `web/public/data/` is generated. Don't edit it by hand.

- The **Refresh game data** workflow rebuilds it 15 days after its last run, when a Forever patch makes the addon out of date, from the Actions tab, or when you push a tag named `refresh-<anything>` (it deletes the tag). The **Start a due data refresh** workflow checks every day whether it's time, so a refresh you start yourself moves the next one. When the last refresh or deploy failed, that daily check fails too, with a link to the failed run, and no refresh starts by itself until a run succeeds. The refresh checks `main`, rebuilds the data, and when something changed tests, releases and publishes by itself. The rebuild posts a notice saying which Battle.net keys hold quest reward items. If its release job fails, fix the cause and use **Re-run failed jobs**: the rebuilt data is reused. When it says the rebuild is out of date (`main`'s builders or data changed while it ran), start the refresh again instead. Don't re-run a failed addon update whose upload step already succeeded: it would upload the same addon version to CurseForge a second time; release it by hand from `main` instead, then start a refresh. When only its Publish step failed, run **Publish planner** by hand, then start a refresh.
- The same workflow keeps the addon loadable after a Forever patch: when the game's interface number changes, it updates the addon's `## Interface` (the scanner's and probe's too), raises its version and runs every test. If they pass, it uploads the addon to CurseForge and, once that worked, releases the site. The tests use a fake client, so check a new version once in game, and copy the scanner into your AddOns folder again.
- To run `data/build.py` yourself, put `BLIZZARD_CLIENT_ID=…` and `BLIZZARD_CLIENT_SECRET=…` in `~/.config/blizzard-api.env`. Downloads are cached in `data/cache/`, which isn't committed.
- By hand, when Forever changes them: the hover maps (`node tools/build-maps.ts`), what Wowhead says about recipes and trainers (`node tools/read-wowhead-recipes.ts`) and vendor stock limits (`node tools/build-vendor-stock.ts`).
- Items Forever hides are checked in game with the developer addon in `addons/UpgradinatorScanner/`: `/upscan`, `/reload`, then `node tools/check-item-scan.ts "<WoW folder>"`. `node tools/check-item-scan-due.ts` says whether a scan is due: a newer Forever build, or listed items the last scan didn't cover.
- What the trade camps sell for Merchant's Favor is read in game with the developer addon in `addons/UpgradinatorProbe/`: delete its old save (`UpgradinatorProbe.lua` in your account's `SavedVariables`), copy it into your AddOns folder, open each trade-camp vendor, `/reload`, then `node tools/read-favor-vendors.ts "<WoW folder>"` writes `web/public/data/favor-items.js`. Take the probe out again afterwards. Do this when a patch changes the camps' patterns or prices.
- To see Buy and enchant in game, run `node tools/build-auction-addon.ts "<AddOns folder>"`, restart WoW and type `/upbuy`. It needs the Upgradinator addon and TradeSkillMaster, and counts vendors when Questie is installed. Build it again after the gear rules or the game data change.
- `node tools/game-build-changes.ts [old build] [new build]` lists what a Forever build changed in the recipes and items the planner has. Read it with a patch's notes.

## The addon

A new Upgradinator version changes `## Version` in its `.toc`, `ADDON_VERSION` in its Lua and `NEWEST_ADDON_VERSION` in `web/src/addon.ts` together (a test fails if they differ); the site then tells players with an older addon to update. To publish it, push a tag `addon-vX.Y.Z` on the release branch before its merges, so the site goes live only once the upload worked (the `release` skill does both): the "Upload addon to CurseForge" workflow uploads it, with QuestieDB as a required and TradeSkillMaster as an optional dependency. It needs a CurseForge API token in the repository secret `CF_API_KEY`.

## Branches and releases

git-flow: work happens on `feature/*`, which merges into `develop` once its tests pass and nothing goes live. A release takes everything waiting on `develop` at once: a `release/X.Y.Z` branch gets the slower checks and their fixes, then merges into `main` with a `vX.Y.Z` tag and back into `develop`. Every push to `main` publishes the site through GitHub Pages, and the version shows in the page header. The data refresh releases from `main` as a `hotfix/X.Y.Z` and then merges `main` into `develop`, so features waiting on `develop` never go out with it.

Git hooks keep to that flow. They refuse commits outside `feature/*` and `release/*`, and merges or pushes of `develop` and `main` outside those steps. Turn them on once per clone, in Git Bash:

```bash
git config core.hooksPath "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.githooks"
```

Finishing a feature and releasing both take the release lock first (`node tools/git-guard.ts lock <branch>`, then `unlock` when done), so they never run at once.
