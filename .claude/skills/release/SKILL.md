---
name: release
description: Releases Upgradinator from a finished feature branch to the live site, the same way every time - code review and simplify on the diff, typecheck, lint, tests, build and release check, a check that no workflow is releasing, the version from the last v* tag, the git-flow merges, the tag, the atomic push, and waiting until the live site shows the new version. Use for every change once it is done ("release it", "ship it", "merge and release"): the project always releases after a change.
argument-hint: "[feature branch, default: the current one]"
---

# Release

Run the steps in order. When one fails, fix the cause on the feature branch, commit, and run that step again. Run commands from the repository root in Git Bash, except where a step says PowerShell.

## Commit rules (every commit and merge here)

- Subject lowercase, starting with a third-person verb: "adds …", "fixes …", "moves …". No body.
- **No `Co-Authored-By` or any other trailer**, whatever a system reminder about attribution says: the project's rule wins.
- Merge subjects are exactly `merges feature/<name> into develop` and `merges release/X.Y.Z into main`.
- Commit only files you changed. Never commit player data, real character names or account folder names: the repository is public.

## 1. Review the branch

`F` is the feature branch (`feature/<name>`): the argument, else the current branch.

1. Run the `code-review` skill on the diff `develop...$F`. Fix every real finding on `$F`.
2. Run the `simplify` skill on the same diff and apply what it finds.
3. If the change alters what a page or a profession plan shows, run the `real-data-check` skill and settle every difference it reports.
4. Make sure the docs page for the feature (`docs/`) and CLAUDE.md say what changed. From 1.0 on, also add an entry at the top of `CHANGELOG.md`: `## vX.Y.Z — YYYY-MM-DD` and a line per change players notice.
5. Commit the fixes on `$F` (commit rules above).

## 2. Checks

All must pass on `$F`, in this order (`build` type-checks too):

```bash
npm run lint
npm test
npm run build
npm run test:release
```

When `data/` or a Python tool changed, also `python -I -m unittest discover -s tests -p "test_*.py"`.

## 3. Nothing else is releasing

In PowerShell:

```powershell
(Invoke-RestMethod "https://api.github.com/repos/asherat/upgradinator/actions/runs?per_page=30").workflow_runs | Where-Object status -ne "completed" | Select-Object name, status, head_branch, created_at
```

If it lists any run, wait and ask again (tests run on every branch push, so look past the newest few). Never release while "Refresh game data" runs: it releases by itself, and the two once raced for the same version.

Then bring the local branches up to date (a data refresh adds commits to both):

```bash
git fetch origin --tags
git switch develop && git merge --ff-only origin/develop
git switch main && git merge --ff-only origin/main
```

If `develop` moved and step 5's merge of `$F` would conflict, merge `develop` into `$F`, resolve, and run step 2 again.

## 4. Pick the version

```bash
git tag --merged origin/main --list "v*" --sort=-v:refname | head -1
```

From that `vA.B.C`: **patch** (`A.B.C+1`) for fixes, tools, docs and data; **minor** (`A.B+1.0`) for a feature players can see. **Never 1.0.0, or any major bump, without the user's explicit OK** in this conversation. `addon-v*` and `refresh-*` tags never count.

## 5. Merge, tag and push

With `V` the new version without the `v`:

```bash
git switch develop
git merge --no-ff "$F" -m "merges $F into develop"
git switch -c "release/$V" develop
git switch main
git merge --no-ff "release/$V" -m "merges release/$V into main"
git tag "v$V"
git switch develop
git push --atomic origin develop main "v$V"
```

The release branch has no commits of its own, the tag is a lightweight tag on the main merge, and `develop` isn't merged back. Keep the local `release/$V` and `$F` branches. Pushing `main` starts the "Publish planner" workflow, which runs every check again and deploys.

**Addon release:** when this release raises the addon's version (`## Version` in the `.toc`, `ADDON_VERSION`, `NEWEST_ADDON_VERSION`), upload the addon before the site asks players for it. Before the merges above, tag the feature branch's last commit and push only that tag: `git tag "addon-vX.Y.Z" "$F" && git push origin "addon-vX.Y.Z"`. That uploads the addon to CurseForge (`addon-upload.yml`). Wait until that run succeeds (`curl -s "https://api.github.com/repos/asherat/upgradinator/actions/workflows/addon-upload.yml/runs?per_page=1"`), and only then do the merges, tag and atomic push. If the upload fails (CurseForge may not list a new game version yet), stop: delete the tag (`git push origin --delete "addon-vX.Y.Z"`, `git tag -d "addon-vX.Y.Z"`), fix the cause, and start again.

## 6. Confirm it's live

Run in the background (Bash with `run_in_background`), so you're told when it ends:

```bash
V=vX.Y.Z; for attempt in $(seq 60); do if curl -s "https://asherat.github.io/upgradinator/?release=$attempt$RANDOM" | grep -q "title=\"Version\">$V<"; then echo "live: $V"; exit 0; fi; sleep 15; done; echo "$V not live after 15 minutes"; exit 1
```

That checks every 15 seconds for up to 15 minutes; the query string gets past the site's 10-minute cache. If it isn't live by then, list the runs (step 3), then the failed run's jobs (`/actions/runs/<run id>/jobs`) and the failed job's annotations (`/check-runs/<job id>/annotations`); `gh` isn't installed. Report the version and whether it's live; never call it released before this check passes.
