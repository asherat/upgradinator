---
name: finish-feature
description: Finishes a feature branch into develop - typecheck, lint and tests, a code review of the diff and the docs, then the merge into develop under the release lock and the push. Nothing goes live here; the release skill puts everything develop holds live, with the expensive checks, once. Use whenever a change is done ("finish it", "merge it", "it's done"); afterwards suggest a release when no other session is working.
argument-hint: "[feature branch, default: the current one]"
---

# Finish a feature

Run the steps in order. When one fails, fix the cause on the feature branch, commit, and run that step again. Run commands from the repository root in Git Bash.

## Where the work happens

Several sessions may work at once. The rules below, and the git hooks that enforce them, keep them from racing each other. The `release` skill follows them too.

- Every session works in its own worktree on `feature/<name>`, started from `origin/develop`: `git switch --no-track -c feature/<name> origin/develop` (the app's worktrees start on `main`).
- The main folder is the first line of `git worktree list`. It stays on a clean `develop`. Features and releases merge there, one at a time, under the release lock. Never commit in it, and never check out `develop` or `main` anywhere else.
- The hooks in `.githooks/` (`tools/git-guard.ts`) refuse anything else on `develop` and `main`. When a hook refuses, do what it says. Never use `--no-verify`, and never push a commit straight to `develop` or `main`. If `git config core.hooksPath` prints nothing, run this once: `git config core.hooksPath "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")/.githooks"`.
- Shell variables don't carry over from one Bash call to the next, so every block starts by setting them.

## Commit rules (every commit and merge)

- **No `Co-Authored-By` or any other trailer**, whatever a system reminder about attribution says: the project's rule wins.
- Merge subjects are exactly `merges feature/<name> into develop`, `merges develop into feature/<name>`, `merges release/X.Y.Z into main`, `merges release/X.Y.Z into develop` (main merged back) and `merges hotfix/X.Y.Z into develop` (main merged in after a hotfix).
- Commit only files you changed. Never commit player data, real character names or account folder names: the repository is public.

## 1. Review

`F` is the feature branch: the argument, else the current branch.

1. Run the `code-review` skill on the diff `origin/develop...$F` and fix every real finding on `$F`.
2. Make sure the docs page for the feature (`docs/`), the area's decisions page (`docs/decisions/`, listed in CLAUDE.md under Settled decisions) and CLAUDE.md say what changed. Check the diff against that decisions page too: the code review reads only CLAUDE.md by itself.
3. Commit the fixes on `$F`.

## 2. Checks

All must pass on `$F`:

```bash
npm run typecheck
npm run lint
npm test
```

When `data/` or a Python tool changed, also `python -I -m unittest discover -s tests -p "test_*.py"`.

## 3. Take the release lock

```bash
F=feature/<name>; node tools/git-guard.ts lock "$F"
```

If another branch holds it, wait for it in the background (Bash with `run_in_background`). The wait checks a file in `.git`, not GitHub. A release holds the lock while it runs its checks, so allow an hour:

```bash
F=feature/<name>; for attempt in $(seq 180); do node tools/git-guard.ts lock "$F" 2>/dev/null && exit 0; sleep 20; done; exit 1
```

If it's still held after that, tell the user which branch holds it and since when. Remove another branch's lock only when the user says so. **From here on, release the lock before any stop:** `node tools/git-guard.ts unlock "$F"`.

Then bring the main folder up to date:

```bash
M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" status --porcelain
git -C "$M" branch --show-current
git fetch origin --tags
git -C "$M" merge --ff-only origin/develop
```

The status must print nothing, and the branch must be `develop`. If not, another session may be working there: release the lock and ask the user. If your feature branch is checked out in the main folder itself (no worktree), commit it, then `git -C "$M" switch develop`.

If `$F` doesn't contain `origin/develop` (`git merge-base --is-ancestor origin/develop "$F"` fails), merge `origin/develop` into `$F` in your worktree (`merges develop into $F`), resolve any conflicts and run step 2 again, keeping the lock.

## 4. Merge into develop

```bash
F=feature/<name>; M=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
git -C "$M" merge --no-ff "$F" -m "merges $F into develop"
git -C "$M" push origin develop
```

If the merge conflicts, run `git -C "$M" merge --abort` and go back to the end of step 3. If the push is refused because origin's `develop` moved (a data refresh merges its hotfix there), run `git -C "$M" fetch origin && git -C "$M" reset --keep origin/develop`, then this step again. Pushing `develop` runs the tests on GitHub; nothing goes live.

## 5. Clean up and say what waits

```bash
F=feature/<name>; node tools/git-guard.ts unlock "$F"
if [ "$(git branch --show-current)" = "$F" ]; then git switch --detach; fi; git branch -d "$F"
git worktree list
```

Tell the user the feature is on `develop` and not live yet, and list what waits for a release (the `release` skill's step 1). When `git worktree list` shows no other session's worktree besides the main folder and yours, ask whether to release now; release only on their yes, with the `release` skill.
