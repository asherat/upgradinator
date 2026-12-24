import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { lockPath, pushProblems, pushedRefsOf } from "../tools/git-guard.ts";
import type { Commit, PushFacts } from "../tools/git-guard.ts";

const HOOKS = path.resolve(import.meta.dirname, "../.githooks");
const GUARD = path.resolve(import.meta.dirname, "../tools/git-guard.ts");
const NO_OBJECT = "0000000000000000000000000000000000000000";
const TEMPORARY_FOLDERS: string[] = [];

after(function removeTemporaryFolders() {
  for (const folder of TEMPORARY_FOLDERS) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

interface Outcome {
  status: number | null;
  output: string;
}

function isolatedEnvironment(root: string): NodeJS.ProcessEnv {
  const emptyConfig = path.join(root, "empty.gitconfig");
  fs.writeFileSync(emptyConfig, "");
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: emptyConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com"
  };
}

function repository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "git-guard-"));
  TEMPORARY_FOLDERS.push(root);
  const work = path.join(root, "work");
  const environment = isolatedEnvironment(root);
  function run(command: string, args: string[]): Outcome {
    const result = spawnSync(command, args, { cwd: work, env: environment, encoding: "utf8" });
    return { status: result.status, output: result.stdout + result.stderr };
  }
  function git(...args: string[]): Outcome {
    return run("git", args);
  }
  function guard(...args: string[]): Outcome {
    return run(process.execPath, [GUARD].concat(args));
  }
  spawnSync("git", ["init", "--quiet", "--bare", "remote.git"], { cwd: root, env: environment });
  spawnSync("git", ["init", "--quiet", "-b", "develop", "work"], { cwd: root, env: environment });
  git("config", "core.hooksPath", HOOKS);
  git("remote", "add", "origin", path.join(root, "remote.git"));
  git("commit", "--quiet", "--no-verify", "--allow-empty", "-m", "starts");
  git("branch", "main");
  git("push", "--quiet", "--no-verify", "origin", "develop", "main");
  return { git, guard };
}

function finishedFeature(repo: ReturnType<typeof repository>): void {
  repo.git("switch", "--quiet", "-c", "feature/a");
  assert.equal(repo.git("commit", "--quiet", "--allow-empty", "-m", "adds a").status, 0);
  repo.git("switch", "--quiet", "develop");
}

test("commits go only on feature and release branches", function commitsOnFeatureBranches() {
  const repo = repository();
  const onDevelop = repo.git("commit", "--allow-empty", "-m", "fixes it");
  assert.notEqual(onDevelop.status, 0);
  assert.match(onDevelop.output, /Never commit on develop/);
  repo.git("switch", "--quiet", "-c", "claude/session");
  assert.match(repo.git("commit", "--allow-empty", "-m", "fixes it").output, /Commit on a feature or release branch, not claude\/session/);
  repo.git("switch", "--quiet", "--detach");
  assert.match(repo.git("commit", "--allow-empty", "-m", "fixes it").output, /detached HEAD/);
  repo.git("switch", "--quiet", "-c", "feature/fix");
  assert.equal(repo.git("commit", "--quiet", "--allow-empty", "-m", "fixes it").status, 0);
});

test("a merge into develop needs the release lock", function mergeNeedsTheLock() {
  const repo = repository();
  finishedFeature(repo);
  const withoutLock = repo.git("merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop");
  assert.notEqual(withoutLock.status, 0);
  assert.match(withoutLock.output, /needs the release lock/);
  repo.git("merge", "--abort");
  assert.equal(repo.guard("lock", "feature/a").status, 0);
  assert.equal(repo.git("merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop").status, 0);
});

test("develop is pushed only from the local branch, under the lock, with git-flow merges", function developPushRules() {
  const repo = repository();
  finishedFeature(repo);
  repo.guard("lock", "feature/a");
  repo.git("merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop");
  repo.guard("unlock", "feature/a");
  assert.match(repo.git("push", "origin", "develop").output, /needs the release lock/);
  repo.guard("lock", "feature/a");
  assert.match(repo.git("push", "origin", "feature/a:develop").output, /from the local develop branch/);
  repo.git("commit", "--quiet", "--no-verify", "--allow-empty", "-m", "fixes it on develop");
  assert.match(repo.git("push", "origin", "develop").output, /takes only git-flow merges .*"fixes it on develop"/);
  repo.git("reset", "--quiet", "--hard", "HEAD~1");
  assert.equal(repo.git("push", "--quiet", "origin", "develop").status, 0);
});

test("a release takes fixes on its branch, and main and develop both take it, pushed with its tag", function releaseFlow() {
  const repo = repository();
  finishedFeature(repo);
  repo.guard("lock", "feature/a");
  repo.git("merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop");
  assert.equal(repo.git("push", "--quiet", "origin", "develop").status, 0);
  repo.guard("unlock", "feature/a");
  repo.guard("lock", "release/0.1.0");
  repo.git("switch", "--quiet", "-c", "release/0.1.0");
  assert.equal(repo.git("commit", "--quiet", "--allow-empty", "-m", "fixes the release").status, 0);
  repo.git("switch", "--quiet", "main");
  repo.git("merge", "--no-ff", "release/0.1.0", "-m", "merges release/0.1.0 into main");
  repo.git("tag", "v0.1.0");
  assert.match(repo.git("push", "origin", "main", "v0.1.0").output, /develop holds all of main/);
  repo.git("switch", "--quiet", "develop");
  repo.git("merge", "--no-ff", "main", "-m", "merges release/0.1.0 into develop");
  assert.match(repo.git("push", "origin", "develop", "main").output, /together with its v0\.1\.0 tag/);
  assert.equal(repo.git("push", "--quiet", "--atomic", "origin", "develop", "main", "v0.1.0").status, 0);
  assert.equal(repo.guard("unlock", "release/0.1.0").status, 0);
});

function factsFrom(answers: Record<string, Commit[]>, lockBranch: string | null, ancestors: string[]): PushFacts {
  let lock = null;
  if (lockBranch !== null) {
    lock = { branch: lockBranch, since: "2026-12-11T00:00:00.000Z" };
  }
  return {
    lock: lock,
    commitsBetween(remoteSha: string, localSha: string, firstParentOnly: boolean) {
      let key = remoteSha + ".." + localSha;
      if (firstParentOnly) {
        key += " first";
      }
      return answers[key] ?? [];
    },
    commitOf(sha: string) {
      return sha;
    },
    isAncestor(ancestor: string, descendant: string) {
      return ancestors.indexOf(ancestor + " in " + descendant) !== -1;
    }
  };
}

const DEVELOP_PUSH = pushedRefsOf("refs/heads/develop ddd refs/heads/develop aaa\n");

test("develop takes only the lock holder's merge, and merges of what main already has", function onlyTheHoldersMerge() {
  const other = { "aaa..ddd first": [{ subject: "merges feature/b into develop", parents: ["aaa", "fff"] }] };
  assert.deepEqual(pushProblems(DEVELOP_PUSH, factsFrom(other, "feature/a", [])), [
    "feature/a holds the release lock, so develop takes only \"merges feature/a into develop\" or main's hotfixes, not \"merges feature/b into develop\"."
  ]);
  const hotfix = { "aaa..ddd first": [{ subject: "merges feature/a into develop", parents: ["hhm", "fff"] }, { subject: "merges hotfix/0.1.1 into develop", parents: ["aaa", "hhh"] }] };
  assert.deepEqual(pushProblems(DEVELOP_PUSH, factsFrom(hotfix, "feature/a", ["hhh in refs/remotes/origin/main"])), []);
});

const RELEASE_PUSH = pushedRefsOf("refs/heads/develop ddd refs/heads/develop aaa\nrefs/heads/main mmm refs/heads/main ooo\nrefs/tags/v0.1.0 mmm refs/tags/v0.1.0 " + NO_OBJECT + "\n");
const RELEASE_ANSWERS: Record<string, Commit[]> = {
  "aaa..ddd first": [{ subject: "merges release/0.1.0 into develop", parents: ["aaa", "mmm"] }],
  "ooo..mmm first": [{ subject: "merges release/0.1.0 into main", parents: ["ooo", "rrr"] }]
};

test("main moves only when the develop pushed with it holds all of main", function mainReleasesDevelop() {
  assert.deepEqual(pushProblems(RELEASE_PUSH, factsFrom(RELEASE_ANSWERS, "release/0.1.0", ["mmm in ddd"])), []);
  assert.match(pushProblems(RELEASE_PUSH, factsFrom(RELEASE_ANSWERS, "release/0.1.0", [])).join(), /develop holds all of main/);
  const mainAlone = pushedRefsOf("refs/heads/main mmm refs/heads/main ooo\nrefs/tags/v0.1.0 mmm refs/tags/v0.1.0 " + NO_OBJECT + "\n");
  assert.match(pushProblems(mainAlone, factsFrom(RELEASE_ANSWERS, "release/0.1.0", ["mmm in ddd"])).join(), /push develop, main and the tag together/);
});

test("a release goes out only under the version its branch names", function tagMatchesTheRelease() {
  const wrongTag = RELEASE_PUSH.slice(0, 2).concat(pushedRefsOf("refs/tags/v1.0.0 mmm refs/tags/v1.0.0 " + NO_OBJECT + "\n"));
  assert.deepEqual(pushProblems(wrongTag, factsFrom(RELEASE_ANSWERS, "release/0.1.0", ["mmm in ddd"])), ["Push main together with its v0.1.0 tag, in one atomic push."]);
});

test("a forced push can't take commits back from develop", function developOnlyMovesForward() {
  const repo = repository();
  finishedFeature(repo);
  repo.guard("lock", "feature/a");
  repo.git("merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop");
  assert.equal(repo.git("push", "--quiet", "origin", "develop").status, 0);
  repo.git("reset", "--quiet", "--hard", "HEAD~1");
  const forced = repo.git("push", "--force", "origin", "develop");
  assert.notEqual(forced.status, 0);
  assert.match(forced.output, /develop only moves forward: this push would drop "merges feature\/a into develop"/);
});

test("merges into develop happen only in the main folder", function mergesInTheMainFolder() {
  const repo = repository();
  finishedFeature(repo);
  repo.git("switch", "--quiet", "feature/a");
  repo.git("worktree", "add", "--quiet", "../linked", "develop");
  repo.guard("lock", "feature/a");
  const linked = repo.git("-C", "../linked", "merge", "--no-ff", "feature/a", "-m", "merges feature/a into develop");
  assert.notEqual(linked.status, 0);
  assert.match(linked.output, /only in the main folder/);
});

test("an unreadable lock can be removed", function unreadableLock() {
  const repo = repository();
  const lockFile = lockPath(repo.git("rev-parse", "--path-format=absolute", "--git-common-dir").output.trim());
  fs.writeFileSync(lockFile, "");
  assert.match(repo.guard("lock", "feature/a").output, /an unreadable lock has been releasing/);
  assert.equal(repo.guard("unlock", "feature/a").status, 0);
  assert.equal(repo.guard("lock", "feature/a").status, 0);
});

test("one branch holds the release lock until it lets go", function oneLockHolder() {
  const repo = repository();
  assert.equal(repo.guard("lock", "feature/a").status, 0);
  assert.equal(repo.guard("lock", "feature/a").status, 0);
  const second = repo.guard("lock", "feature/b");
  assert.notEqual(second.status, 0);
  assert.match(second.output, /feature\/a has been releasing since/);
  assert.match(repo.guard("unlock", "feature/b").output, /feature\/a holds the release lock/);
  assert.equal(repo.guard("unlock", "feature/a").status, 0);
  assert.equal(repo.guard("lock", "feature/b").status, 0);
});

test("pushes of other branches and tags are left alone", function otherPushesPass() {
  const refs = pushedRefsOf("refs/heads/feature/a bbb refs/heads/feature/a " + NO_OBJECT + "\nrefs/tags/addon-v0.4.2 ccc refs/tags/addon-v0.4.2 " + NO_OBJECT + "\n");
  assert.deepEqual(pushProblems(refs, factsFrom({}, null, [])), []);
});
