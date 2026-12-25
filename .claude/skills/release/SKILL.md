---
name: release
description: Puts everything waiting on develop live as one release, with the expensive checks run once on a release branch. Use when the user says "release", "ship it" or "put it live", or agrees when finish-feature suggests a release. Features reach develop through the finish-feature skill first.
---

# Release

Follow "Where the work happens" and "Commit rules" in the `finish-feature` skill. Run the steps in order, from the repository root in Git Bash, except where a step says PowerShell. When a check fails, fix the cause on the release branch (`fixes …`), commit, and run that check again.

## 1. What waits, and the version

```bash
git fetch origin --tags --prune
git diff --quiet origin/main origin/develop && echo "nothing waits"
git log --first-parent --format=%s origin/main..origin/develop | grep "^merges feature/"
git log --no-merges --format=%s origin/develop..origin/main
git tag --merged origin/main --list "v*" --sort=-v:refname | head -1
```

When `main` and `develop` hold the same files, nothing waits: say so and stop. The second line lists the waiting features. The third lists hotfixes (a data refresh or addon update) whose merge into `develop` conflicted; step 3 merges them.

From the last `vA.B.C`: **patch** (`A.B.C+1`) when what waits is fixes, tools, docs and data; **minor** (`A.B+1.0`) when any of it is a feature players can see. **Never 1.0.0, or any major bump, without the user's explicit OK** in this conversation. `addon-v*` and `refresh-*` tags never count.

## 2. Take the release lock

```bash
V=X.Y.Z; node tools/git-guard.ts lock "release/$V"
```

If another branch holds it, wait for it as in `finish-feature` step 3, then start again at step 1: the version may have moved. The lock's name must match the release branch: if the version changes later (patch to minor), release the lock and start again at step 1 under the new version. **From here until step 7, release the lock before any stop:** `V=X.Y.Z; node tools/git-guard.ts unlock "release/$V"`.

Check that the data refresh isn't running, and how its last run and the last deploy ended, with one request in PowerShell:

```powershell
$runs = (Invoke-RestMethod "https://api.github.com/repos/asherat/upgradinator/actions/runs?per_page=30").workflow_runs; $runs | Where-Object { $_.status -ne "completed" -and $_.name -eq "Refresh game data" } | Select-Object name, status, created_at; "Refresh game data", "Publish planner" | ForEach-Object { $name = $_; $runs | Where-Object { $_.name -eq $name -and $_.status -eq "completed" } | Select-Object -First 1 name, conclusion, created_at }
```

If it lists a run that isn't completed, or the request fails: release the lock, tell the user, and stop. Go on only when the user says. The refresh releases by itself, and the two once raced for the same version.

If the last completed refresh or deploy didn't end in `success`, tell the user before going on, with the failed job's annotation (step 7 says how to read it): only the daily check (`data-refresh-due.yml`) reports it otherwise, and no refresh starts by itself until a run succeeds.

Then bring the main folder up to date as in `finish-feature` step 3, and `main` too: `git fetch origin main:main`.

## 3. Hotfixes develop lacks

When step 1 listed hotfixes, merge `main` into `develop`, named after the newest tag on `main`:

```bash
H=hotfix/X.Y.Z; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" merge --no-ff origin/main -m "merges $H into develop"
```

A conflict in a generated file under `web/public/data/` means both sides changed it: when `develop` changed the builder that writes it, run that builder and take its output; otherwise take the hotfix's file (`git -C "$M" checkout --theirs -- <file>`). A conflict in the addon's version (an addon update while `develop` holds addon work): keep `develop`'s higher `## Version`, take the hotfix's `## Interface`, and keep `## Version`, `ADDON_VERSION` and `NEWEST_ADDON_VERSION` equal (a test checks them). Commit the merge. The push in step 6 takes it along.

## 4. The release branch and its checks

In your worktree (run `npm ci --ignore-scripts` first when `package-lock.json` changed or there is no `node_modules`):

```bash
V=X.Y.Z; git switch --no-track -c "release/$V" refs/heads/develop
```

1. Run the `simplify` skill over the whole release (`origin/main...release/$V`) and commit what it finds.
2. The checks (`build` type-checks too):

   ```bash
   npm run lint
   npm test
   npm run build
   npm run test:release
   ```

   When `data/` or a Python tool changed since `main` (`git diff --name-only origin/main...HEAD`), also `python -I -m unittest discover -s tests -p "test_*.py"`.
3. Run the `real-data-check` skill with base `main`, for the kinds of change the release holds (`git diff --name-only origin/main...HEAD`):
   - anything under `web/`: its page captures (section 2);
   - profession or crafting code or the game data (`web/src/profession-*`, `web/src/crafting-plan.ts`, `web/src/money-back.ts`, `web/src/ui/profession-*`, `web/src/components/Profession*`, `web/public/data/`): every character's plan text too (section 1);
   - nothing under `web/`: neither.

   Every difference must be one a change in the release meant to make; anything else is a bug to fix here. A layout change also gets one look in the browser.
4. From 1.0 on, add the entry at the top of `CHANGELOG.md`: `## vX.Y.Z — YYYY-MM-DD` and a line per change players notice.

Commit every fix on `release/$V`, and run the checks it touches again.

## 5. Addon upload

When the release raises the addon's version (`## Version` in the `.toc`, `ADDON_VERSION`, `NEWEST_ADDON_VERSION`), upload the addon before the site asks players for it. Tag the release branch's last commit and push only that tag: `git tag "addon-vX.Y.Z" "release/$V" && git push origin "addon-vX.Y.Z"`. That uploads it to CurseForge (`addon-upload.yml`). Check its run once, about three minutes later (`curl -s "https://api.github.com/repos/asherat/upgradinator/actions/workflows/addon-upload.yml/runs?per_page=1"`); if it's still running, check again five minutes later, and after three checks tell the user. Go on only once it succeeded. If the upload fails (CurseForge may not list a new game version yet), delete the tag (`git push origin --delete "addon-vX.Y.Z"`, `git tag -d "addon-vX.Y.Z"`), release the lock and tell the user.

## 6. Merge, tag and push

First make sure nothing was released while the checks ran: `git fetch origin && [ "$(git rev-parse origin/main)" = "$(git rev-parse main)" ] && [ "$(git rev-parse origin/develop)" = "$(git rev-parse develop)" ] && echo unchanged`. If it doesn't print `unchanged`, a data refresh or addon update released meanwhile: release the lock and start again at step 1, since the version has moved.

In the main folder. The hooks refuse these merges anywhere else:

```bash
V=X.Y.Z; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" switch main
git -C "$M" merge --no-ff "release/$V" -m "merges release/$V into main"
git -C "$M" tag "v$V"
git -C "$M" switch develop
git -C "$M" merge --no-ff main -m "merges release/$V into develop"
git -C "$M" push --atomic origin develop main "v$V"
```

`develop` takes `main` itself back, so `main` always stays inside `develop`; the hooks check that. The tag is a lightweight tag on the main merge. Pushing `main` starts the "Publish planner" workflow, which runs every check again and deploys.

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

Once it's live, delete the release branch. The tag marks the release, and `develop` holds the rest:

```bash
V=X.Y.Z; if [ "$(git branch --show-current)" = "release/$V" ]; then git switch --detach; fi; git branch -d "release/$V"
```

If it isn't live, keep them until the fix is out. Report the version, what it holds and whether it's live. Never call it released before the live check passes.

## When the live site is broken

A bug that stops players from using the live site doesn't wait for everything on `develop`. The steps are the same, with these differences:

- **Step 1:** the version is the next patch, whatever waits on `develop`. The user still says yes first.
- **Step 4:** start the branch from what is live (`git switch --no-track -c "release/$V" refs/remotes/origin/main`) and commit only the fix, with a test that fails without it. Skip `simplify` and `real-data-check`; run every other check.
- **Step 6:** the merge into `develop` may conflict where `develop` changed the same code. Keep both changes, and run lint and the tests on `develop` before the push.
