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
  assert.match(repo.git("push", "origin", "main", "v0.1.0").output, /develop as well/);
  repo.git("switch", "--quiet", "develop");
  repo.git("merge", "--no-ff", "release/0.1.0", "-m", "merges release/0.1.0 into develop");
  assert.match(repo.git("push", "origin", "develop", "main").output, /together with its vX\.Y\.Z tag/);
  assert.equal(repo.git("push", "--quiet", "--atomic", "origin", "develop", "main", "v0.1.0").status, 0);
  assert.equal(repo.guard("unlock", "release/0.1.0").status, 0);
});

test("develop takes only the lock holder's merge", function onlyTheHoldersMerge() {
  const refs = pushedRefsOf("refs/heads/develop bbb refs/heads/develop aaa\n");
  const mainline = [{ subject: "merges feature/b into develop", parents: ["aaa", "fff"] }];
  assert.deepEqual(pushProblems(refs, factsWith(mainline, mainline)), [
    "feature/a holds the release lock, so develop takes only \"merges feature/a into develop\", not \"merges feature/b into develop\"."
  ]);
});

function factsFrom(answers: Record<string, Commit[]>, lockBranch: string): PushFacts {
  return {
    lock: { branch: lockBranch, since: "2026-12-11T00:00:00.000Z" },
    commitsBetween(remoteSha: string, localSha: string, firstParentOnly: boolean) {
      let key = remoteSha + ".." + localSha;
      if (firstParentOnly) {
        key += " first";
      }
      return answers[key] ?? [];
    },
    commitOf(sha: string) {
      return sha;
    }
  };
}

const RELEASE_PUSH = "refs/heads/develop ddd refs/heads/develop aaa\nrefs/heads/main mmm refs/heads/main ooo\nrefs/tags/v0.1.0 mmm refs/tags/v0.1.0 " + NO_OBJECT + "\n";
const RELEASE_ANSWERS: Record<string, Commit[]> = {
  "aaa..ddd first": [{ subject: "merges release/0.1.0 into develop", parents: ["aaa", "rrr"] }],
  "ooo..mmm first": [{ subject: "merges release/0.1.0 into main", parents: ["ooo", "rrr"] }]
};

test("main takes only a release develop holds too, and only once develop has main's hotfixes", function mainReleasesDevelop() {
  assert.deepEqual(pushProblems(pushedRefsOf(RELEASE_PUSH), factsFrom(RELEASE_ANSWERS, "release/0.1.0")), []);
  const notOnDevelop = Object.assign({ "refs/heads/develop..rrr": [{ subject: "fixes the release", parents: ["ddd"] }] }, RELEASE_ANSWERS);
  assert.match(pushProblems(pushedRefsOf(RELEASE_PUSH), factsFrom(notOnDevelop, "release/0.1.0")).join(), /develop holds too/);
  const hotfixMissing = Object.assign({ "refs/heads/develop..ooo": [{ subject: "refreshes the game data", parents: ["hhh"] }, { subject: "merges hotfix/0.0.9 into main", parents: ["nnn", "hhh"] }] }, RELEASE_ANSWERS);
  assert.deepEqual(pushProblems(pushedRefsOf(RELEASE_PUSH), factsFrom(hotfixMissing, "release/0.1.0")), ["develop lacks a hotfix main has (\"refreshes the game data\"): merge the hotfix branch into develop first."]);
});

test("develop takes a hotfix merge beside the lock holder's, main's merges included", function takesHotfixMerge() {
  const answers: Record<string, Commit[]> = {
    "aaa..ddd first": [{ subject: "merges feature/a into develop", parents: ["hhm", "fff"] }, { subject: "merges hotfix/0.1.1 into develop", parents: ["aaa", "hhh"] }],
    "aaa..ddd": [{ subject: "merges release/0.1.0 into main", parents: ["ooo", "rrr"] }]
  };
  assert.deepEqual(pushProblems(pushedRefsOf("refs/heads/develop ddd refs/heads/develop aaa\n"), factsFrom(answers, "feature/a")), []);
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

function factsWith(mainline: Commit[], everything: Commit[]): PushFacts {
  return {
    lock: { branch: "feature/a", since: "2026-12-11T00:00:00.000Z" },
    commitsBetween(_remoteSha: string, _localSha: string, firstParentOnly: boolean) {
      if (firstParentOnly) {
        return mainline;
      }
      return everything;
    },
    commitOf(sha: string) {
      return sha;
    }
  };
}

test("develop refuses main's release merges from a branch started on main", function developRefusesMainMerges() {
  const refs = pushedRefsOf("refs/heads/develop bbb refs/heads/develop aaa\r\n");
  const mainline = [{ subject: "merges feature/a into develop", parents: ["aaa", "fff"] }];
  const leaked = mainline.concat([{ subject: "merges release/0.145.18 into main", parents: ["mmm", "ddd"] }]);
  assert.deepEqual(pushProblems(refs, factsWith(mainline, leaked)), [
    "develop would take main's release merges (\"merges release/0.145.18 into main\"): start feature branches from origin/develop, not main."
  ]);
  assert.deepEqual(pushProblems(refs, factsWith(mainline, mainline)), []);
});

test("pushes of other branches and tags are left alone", function otherPushesPass() {
  const refs = pushedRefsOf("refs/heads/feature/a bbb refs/heads/feature/a " + NO_OBJECT + "\nrefs/tags/addon-v0.4.2 ccc refs/tags/addon-v0.4.2 " + NO_OBJECT + "\n");
  const facts = factsWith([], []);
  facts.lock = null;
  assert.deepEqual(pushProblems(refs, facts), []);
});
