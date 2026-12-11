---
name: release
description: Releases Upgradinator from a finished feature branch to the live site, the same way every time - code review and simplify on the diff, typecheck, lint, tests, build and release check, a check that no workflow is releasing, the version from the last v* tag, the git-flow merges, the tag, the atomic push, and waiting until the live site shows the new version. Use for every change once it is done ("release it", "ship it", "merge and release"): the project always releases after a change.
argument-hint: "[feature branch, default: the current one]"
---

# Release

Run the steps in order. When one fails, fix the cause on the feature branch, commit, and run that step again. Run commands from the repository root in Git Bash, except where a step says PowerShell.

## Where the work happens

Several sessions may work at once. The rules below, and the git hooks that enforce them, keep them from racing each other.

- Every session works in its own worktree on `feature/<name>`, started from `origin/develop`: `git switch --no-track -c feature/<name> origin/develop`. The app's worktrees start on `main`, and main's release merges must never reach `develop`.
- The main folder is the first line of `git worktree list`. It stays on a clean `develop`. Releases merge there, one at a time, under the release lock. Never commit in it, and never check out `develop` or `main` anywhere else.
- The hooks in `.githooks/` run `tools/git-guard.ts`. They refuse:
  - commits outside `feature/*`;
  - merges into `develop` or `main` without the lock;
  - pushes of `develop` or `main` that don't come from the local branch, lack the lock, hold anything but git-flow merges, or move `main` without its tag.
- When a hook refuses, do what it says. Never use `--no-verify`, and never push a commit straight to `develop` or `main`. If `git config core.hooksPath` prints nothing, run this once: `git config core.hooksPath "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.githooks"`.
- GitHub's API isn't signed in here. It allows 60 requests an hour, shared by every session on this PC. Ask it once per step and never in a loop. If it answers 403, stop and tell the user.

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

## 3. Take the release lock

Shell variables don't carry over from one Bash call to the next, so every block from here on starts by setting them (with `F` your feature branch, and in step 5 `V` the version):

```bash
F=feature/<name>; node tools/git-guard.ts lock "$F"
```

If another branch holds the lock, wait for it in the background (Bash with `run_in_background`). The wait checks a file in `.git`, not GitHub:

```bash
F=feature/<name>; for attempt in $(seq 90); do node tools/git-guard.ts lock "$F" 2>/dev/null && exit 0; sleep 20; done; exit 1
```

If it's still held after 30 minutes, tell the user which branch holds it and since when. Remove another branch's lock only when the user says so.

**From here until step 6, release the lock before any stop:** `node tools/git-guard.ts unlock "$F"`.

Next, check that the data refresh isn't running, with one request in PowerShell:

```powershell
(Invoke-RestMethod "https://api.github.com/repos/asherat/upgradinator/actions/runs?per_page=30").workflow_runs | Where-Object { $_.status -ne "completed" -and $_.name -eq "Refresh game data" } | Select-Object name, status, created_at
```

If it lists a run, or the request fails: release the lock, tell the user, and stop. Go on only when the user says. Never release while "Refresh game data" runs: it releases by itself, and the two once raced for the same version.

Then bring the main folder up to date. A data refresh adds commits to both `develop` and `main`:

```bash
F=feature/<name>; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" status --porcelain
git -C "$M" branch --show-current
git fetch origin --tags
git fetch origin main:main
git -C "$M" merge --ff-only origin/develop
```

The status must print nothing, and the branch must be `develop`. If not, another session may be working there: release the lock and ask the user. If your own feature branch is checked out in the main folder (no worktree), commit it, then `git -C "$M" switch develop`.

If `$F` doesn't contain `origin/develop` (`git merge-base --is-ancestor origin/develop "$F"` fails), merge `origin/develop` into `$F` in your worktree (`merges develop into $F`). Resolve any conflicts and run step 2 again, keeping the lock.

## 4. Pick the version

```bash
git tag --merged origin/main --list "v*" --sort=-v:refname | head -1
```

From that `vA.B.C`: **patch** (`A.B.C+1`) for fixes, tools, docs and data; **minor** (`A.B+1.0`) for a feature players can see. **Never 1.0.0, or any major bump, without the user's explicit OK** in this conversation. `addon-v*` and `refresh-*` tags never count.

## 5. Merge, tag and push

With `V` the new version without the `v`, in the main folder. The hooks refuse these merges anywhere else:

```bash
F=feature/<name>; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)"); V=X.Y.Z
git -C "$M" merge --no-ff "$F" -m "merges $F into develop"
git -C "$M" switch -c "release/$V"
git -C "$M" switch main
git -C "$M" merge --no-ff "release/$V" -m "merges release/$V into main"
git -C "$M" tag "v$V"
git -C "$M" switch develop
git -C "$M" push --atomic origin develop main "v$V"
```

The release branch has no commits of its own, the tag is a lightweight tag on the main merge, and `develop` isn't merged back. Pushing `main` starts the "Publish planner" workflow, which runs every check again and deploys. If the merge of `$F` conflicts, run `git -C "$M" merge --abort` and go back to the end of step 3.

**Addon release:** when this release raises the addon's version (`## Version` in the `.toc`, `ADDON_VERSION`, `NEWEST_ADDON_VERSION`), upload the addon before the site asks players for it. Before the merges above, tag the feature branch's last commit and push only that tag: `git tag "addon-vX.Y.Z" "$F" && git push origin "addon-vX.Y.Z"`. That uploads the addon to CurseForge (`addon-upload.yml`). Check its run once, about three minutes later (`curl -s "https://api.github.com/repos/asherat/upgradinator/actions/workflows/addon-upload.yml/runs?per_page=1"`). If it's still running, check again five minutes later, and after three checks tell the user. Do the merges, tag and atomic push only once it succeeded. If the upload fails (CurseForge may not list a new game version yet), stop: delete the tag (`git push origin --delete "addon-vX.Y.Z"`, `git tag -d "addon-vX.Y.Z"`), release the lock, fix the cause, and start again.

## 6. Confirm it's live

Run in the background (Bash with `run_in_background`), so you're told when it ends:

```bash
V=vX.Y.Z; for attempt in $(seq 60); do if curl -s "https://asherat.github.io/upgradinator/?release=$attempt$RANDOM" | grep -q "title=\"Version\">$V<"; then echo "live: $V"; exit 0; fi; sleep 15; done; echo "$V not live after 15 minutes"; exit 1
```

That checks the site every 15 seconds for up to 15 minutes. The site isn't GitHub's API, so this costs no requests. The query string gets past the site's 10-minute cache. If it isn't live by then, list the runs once (step 3), then the failed run's jobs (`/actions/runs/<run id>/jobs`) and the failed job's annotations (`/check-runs/<job id>/annotations`); `gh` isn't installed.

Then release the lock, whether or not the version went live:

```bash
F=feature/<name>; node tools/git-guard.ts unlock "$F"
```

Once it's live, delete the two branches. The tag marks the release, and `develop` holds the feature:

```bash
F=feature/<name>; V=X.Y.Z; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" branch -d "release/$V"
if [ "$(git branch --show-current)" = "$F" ]; then git switch --detach; fi; git branch -d "$F"
```

If it isn't live, keep them until the fix is out.

Report the version and whether it's live. Never call it released before the live check passes.
