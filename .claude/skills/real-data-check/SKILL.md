---
name: real-data-check
description: Compares a base (develop, or main for a release) and a branch on the same real inputs before releasing anything that changes what the pages or profession plans show - every character's profession plan text from the real WoW folder, and ten page states captured as HTML from both builds in one run. Use on a release branch (the release skill calls it with base main, for the kinds of change the release holds), after a refactor that must change nothing players see, or when asked to check a change against real data.
argument-hint: "[base, default: develop]"
---

# Real-data check

Both checks read the real WoW folder and write only to the temp folder. Their output holds real character names: never copy it into the repository, a commit, an issue or the docs.

## 0. Set up

In Git Bash, from the repository root, on the branch to check:

```bash
WOW="<WoW folder>"
T="$(node -p "require('os').tmpdir()")"
BASE="$T/upgradinator-base"
REF=develop
blank() { sed -E 's/Planned [0-9]+ [A-Za-z]+, [0-9:]+/Planned …/' "$1"; }
```

`WOW` is the `_forever_` folder (the maintainer's is in the project memory; ask if you don't know it). Read it, never write there.

`REF` is the base: the argument, else `develop`. Build it in its own worktree, and the branch here:

```bash
git worktree remove --force "$BASE" 2>/dev/null
git worktree add --detach "$BASE" "$REF"
(cd "$BASE" && npm ci --ignore-scripts --no-audit --no-fund && npm run build)
npm run build
```

## 1. Profession plans

Run base and branch **back to back**: TSM's `AppData.lua` changes whenever the TSM app syncs, and then the prices differ.

```bash
APPDATA_LUA="$WOW/Interface/AddOns/TradeSkillMaster_AppHelper/AppData.lua"
BEFORE=$(stat -c %Y "$APPDATA_LUA")
(cd "$BASE" && node tools/review-profession-plans.ts "$WOW" "$T/upgradinator-plans-base.txt")
node tools/review-profession-plans.ts "$WOW" "$T/upgradinator-plans-branch.txt"
[ "$BEFORE" = "$(stat -c %Y "$APPDATA_LUA")" ] || echo "TSM synced during the runs: run both again"
diff <(blank "$T/upgradinator-plans-base.txt") <(blank "$T/upgradinator-plans-branch.txt")
```

- Each run must end with `0 problems` (repeats, "undefined", "NaN").
- `diff` shows what the change does to every character's Easy and Profit plans. "Planned …" times are blanked because each run plans at its own time.
- Also read the branch file for the plans the change touches: a plan can read wrong without differing.

## 2. Page captures

```bash
node tools/capture-pages.ts "$WOW" "$BASE/dist" dist "$T/upgradinator-captures"
```

It serves both builds, seeds each browser's private file system with the made-up save `tools/capture-save.lua` (a level 30 Tauren druid, Leatherworking 140, Skinning 150) plus QuestieDB and TSM read from `$WOW` at run time (they're never copied into the repository: QuestieDB's licence is unclear and TSM is All Rights Reserved), freezes the clock at 2026-12-04T12:00:00Z, and captures ten states as HTML, one tag per line:

1. `01-gear-first-visit`: before any folder
2. `02-gear-loaded`
3. `03-gear-two-picks`: the first and fourth upgrade picked
4. `04-gear-lookahead-6`
5. `05-gear-settings`: Settings open
6. `06-professions-loaded`
7. `07-professions-plan`: the first plan made (Easy)
8. `08-professions-profit`: its Profit tab
9. `09-crafting-list`: Linen Bandage, Heavy Armor Kit and Light Leather added
10. `10-gear-buy-and-enchant`: the Buy and enchant list, with a made-up enchanter on a second account (`tools/capture-save-enchanter.lua`, Enchanting 250) who holds a pair of boots. The save is added only now, so the other states don't change. A build without the list skips it, and the comparison says it's missing there

It prints `same` or `differs` per state and exits with an error on page errors. For each that differs:

```bash
git diff --no-index "$T/upgradinator-captures/base/02-gear-loaded.html" "$T/upgradinator-captures/branch/02-gear-loaded.html"
```

Always compare two builds captured in the same run: icons come from Blizzard's server, and one that fails turns into the question mark, differently on different days. If only an icon differs, run the capture again.

## 3. Judge and clean up

- Every difference must be one the change means to make; anything else is a bug to fix before releasing. A refactor must show **no** differences at all.
- A layout change also gets one look in the browser.
- Remove the base worktree: `git worktree remove --force "$BASE"`.
- Report what differed and why, in words, without pasting character names into anything that leaves this machine.
