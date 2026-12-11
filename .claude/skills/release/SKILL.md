---
name: release
description: Puts everything waiting on develop live as one release - a release branch from develop, the expensive checks once over it (build, release check, simplify, and the real-data check for the kinds of change it holds), fixes on the release branch, then the git-flow merges into main and back into develop, the tag, one atomic push, and waiting until the live site shows the new version. Use when the user says "release", "ship it" or "put it live", or agrees when finish-feature suggests a release. Features reach develop through the finish-feature skill first.
---

# Release

Follow "Where the work happens" and "Commit rules" in the `finish-feature` skill. Run the steps in order, from the repository root in Git Bash, except where a step says PowerShell. When a check fails, fix the cause on the release branch (`fixes …`), commit, and run that check again.

## 1. What waits, and the version

```bash
git fetch origin --tags --prune
git log --first-parent --format=%s origin/main..origin/develop | grep "^merges feature/"
git ls-remote --heads origin "hotfix/*"
git tag --merged origin/main --list "v*" --sort=-v:refname | head -1
```

Only feature merges count as waiting: release and hotfix merges into `develop` never reach `main`. With none, there is nothing to release: say so and stop. A `hotfix/*` branch on GitHub is a data refresh or addon update whose merge into `develop` conflicted; step 3 merges it.

From the last `vA.B.C`: **patch** (`A.B.C+1`) when what waits is fixes, tools, docs and data; **minor** (`A.B+1.0`) when any of it is a feature players can see. **Never 1.0.0, or any major bump, without the user's explicit OK** in this conversation. `addon-v*` and `refresh-*` tags never count.

## 2. Take the release lock

```bash
V=X.Y.Z; node tools/git-guard.ts lock "release/$V"
```

If another branch holds it, wait for it as in `finish-feature` step 3, then start again at step 1: the version may have moved. The lock's name must match the release branch: if the version changes later (patch to minor), release the lock and start again at step 1 under the new version. **From here until step 7, release the lock before any stop:** `V=X.Y.Z; node tools/git-guard.ts unlock "release/$V"`.

Check that the data refresh isn't running, with one request in PowerShell:

```powershell
(Invoke-RestMethod "https://api.github.com/repos/asherat/upgradinator/actions/runs?per_page=30").workflow_runs | Where-Object { $_.status -ne "completed" -and $_.name -eq "Refresh game data" } | Select-Object name, status, created_at
```

If it lists a run, or the request fails: release the lock, tell the user, and stop. Go on only when the user says. The refresh releases by itself, and the two once raced for the same version.

Then bring the main folder up to date:

```bash
M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" status --porcelain
git -C "$M" branch --show-current
git fetch origin main:main
git -C "$M" merge --ff-only origin/develop
```

The status must print nothing, and the branch must be `develop`. If not, another session may be working there: release the lock and ask the user.

## 3. Hotfixes waiting on GitHub

For each `hotfix/X.Y.Z` that step 1 listed:

```bash
H=hotfix/X.Y.Z; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" merge --no-ff "origin/$H" -m "merges $H into develop"
```

A conflict in a generated file under `web/public/data/` means both sides changed it: when `develop` changed the builder that writes it, run that builder and take its output; otherwise take the hotfix's file (`git -C "$M" checkout --theirs -- <file>`). A conflict in the addon's version (an addon update while `develop` holds addon work): keep `develop`'s higher `## Version`, take the hotfix's `## Interface`, and keep `## Version`, `ADDON_VERSION` and `NEWEST_ADDON_VERSION` equal (a test checks them). Commit the merge. The push in step 6 takes it along, and step 7 deletes the branch on GitHub.

## 4. The release branch and its checks

In your worktree:

```bash
V=X.Y.Z; git switch --no-track -c "release/$V" refs/heads/develop
npm ci --ignore-scripts
npm run typecheck
npm run lint
npm test
npm run build
npm run test:release
```

When `data/` or a Python tool changed since `main` (`git diff --name-only origin/main...HEAD`), also `python -I -m unittest discover -s tests -p "test_*.py"`.

Then, over the whole release (`origin/main...release/$V`):

1. Run the `simplify` skill and apply what it finds.
2. Run the `real-data-check` skill with base `main`, for the kinds of change the release holds (`git diff --name-only origin/main...HEAD`):
   - anything under `web/`: its page captures (section 2);
   - profession or crafting code or the game data (`web/src/profession-*`, `web/src/crafting-plan.ts`, `web/src/money-back.ts`, `web/src/ui/profession-*`, `web/src/components/Profession*`, `web/public/data/`): every character's plan text too (section 1);
   - nothing under `web/`: neither.

   Every difference must be one a change in the release meant to make; anything else is a bug to fix here. A layout change also gets one look in the browser.
3. From 1.0 on, add the entry at the top of `CHANGELOG.md`: `## vX.Y.Z — YYYY-MM-DD` and a line per change players notice.

Commit every fix on `release/$V`, and run the checks it touches again.

## 5. Addon upload

When the release raises the addon's version (`## Version` in the `.toc`, `ADDON_VERSION`, `NEWEST_ADDON_VERSION`), upload the addon before the site asks players for it. Tag the release branch's last commit and push only that tag: `git tag "addon-vX.Y.Z" "release/$V" && git push origin "addon-vX.Y.Z"`. That uploads it to CurseForge (`addon-upload.yml`). Check its run once, about three minutes later (`curl -s "https://api.github.com/repos/asherat/upgradinator/actions/workflows/addon-upload.yml/runs?per_page=1"`); if it's still running, check again five minutes later, and after three checks tell the user. Go on only once it succeeded. If the upload fails (CurseForge may not list a new game version yet), delete the tag (`git push origin --delete "addon-vX.Y.Z"`, `git tag -d "addon-vX.Y.Z"`), release the lock and tell the user.

## 6. Merge, tag and push

In the main folder. The hooks refuse these merges anywhere else:

```bash
V=X.Y.Z; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" switch main
git -C "$M" merge --no-ff "release/$V" -m "merges release/$V into main"
git -C "$M" tag "v$V"
git -C "$M" switch develop
git -C "$M" merge --no-ff "release/$V" -m "merges release/$V into develop"
git -C "$M" push --atomic origin develop main "v$V"
```

A release branch without fixes is already on `develop`, so its merge there says "Already up to date". The tag is a lightweight tag on the main merge. Pushing `main` starts the "Publish planner" workflow, which runs every check again and deploys.

## 7. Confirm it's live and clean up

Run in the background (Bash with `run_in_background`), so you're told when it ends:

```bash
V=vX.Y.Z; for attempt in $(seq 60); do if curl -s "https://asherat.github.io/upgradinator/?release=$attempt$RANDOM" | grep -q "title=\"Version\">$V<"; then echo "live: $V"; exit 0; fi; sleep 15; done; echo "$V not live after 15 minutes"; exit 1
```

That checks the site every 15 seconds for up to 15 minutes. The site isn't GitHub's API, so this costs no requests. If it isn't live by then, list the runs once (step 2), then the failed run's jobs (`/actions/runs/<run id>/jobs`) and the failed job's annotations (`/check-runs/<job id>/annotations`); `gh` isn't installed.

Then release the lock, whether or not the version went live:

```bash
V=X.Y.Z; node tools/git-guard.ts unlock "release/$V"
```

Once it's live, delete the release branch and the hotfix branches step 3 merged. The tag marks the release, and `develop` holds the rest:

```bash
V=X.Y.Z; if [ "$(git branch --show-current)" = "release/$V" ]; then git switch --detach; fi; git branch -d "release/$V"
git push origin --delete hotfix/X.Y.Z
```

If it isn't live, keep them until the fix is out. Report the version, what it holds and whether it's live. Never call it released before the live check passes.
