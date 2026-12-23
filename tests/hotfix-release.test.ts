import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ACTION = path.resolve(import.meta.dirname, "../.github/actions/hotfix-release/action.yml");
const SCRIPT_INDENT = "        ";
const TEMPORARY_FOLDERS: string[] = [];

after(function removeTemporaryFolders() {
  for (const folder of TEMPORARY_FOLDERS) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

function actionScript(): string {
  const lines = fs.readFileSync(ACTION, "utf8").split(/\r?\n/);
  const start = lines.findIndex(function isRunLine(line) {
    return line.trim() === "run: |";
  });
  const script: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith(SCRIPT_INDENT)) {
      break;
    }
    script.push(line.slice(SCRIPT_INDENT.length));
  }
  return script.join("\n");
}

function bashCommand(): string {
  if (process.platform !== "win32") {
    return "bash";
  }
  const gitCore = spawnSync("git", ["--exec-path"], { encoding: "utf8" }).stdout.trim();
  return path.resolve(gitCore, "..", "..", "..", "bin", "bash.exe");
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

test("a hotfix lands on develop when a feature was merged there after the job checked out", function hotfixAfterAFeature() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hotfix-release-"));
  TEMPORARY_FOLDERS.push(root);
  const environment = isolatedEnvironment(root);
  const remote = path.join(root, "remote.git");
  function git(folder: string, ...args: string[]): string {
    const result = spawnSync("git", args, { cwd: path.join(root, folder), env: environment, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  spawnSync("git", ["init", "--quiet", "--bare", remote], { env: environment });
  spawnSync("git", ["clone", "--quiet", remote, path.join(root, "seed")], { env: environment });
  git("seed", "switch", "--quiet", "-c", "main");
  git("seed", "commit", "--quiet", "--allow-empty", "-m", "starts");
  git("seed", "branch", "develop");
  git("seed", "push", "--quiet", "origin", "main", "develop");
  spawnSync("git", ["clone", "--quiet", "--branch", "main", remote, path.join(root, "runner")], { env: environment });
  git("seed", "switch", "--quiet", "develop");
  git("seed", "commit", "--quiet", "--allow-empty", "-m", "merges feature/a into develop");
  git("seed", "push", "--quiet", "origin", "develop");
  const feature = git("seed", "rev-parse", "HEAD");
  fs.writeFileSync(path.join(root, "runner", "data.js"), "refreshed\n");
  const release = spawnSync(bashCommand(), ["--noprofile", "--norc", "-eo", "pipefail", "-c", actionScript()], {
    cwd: path.join(root, "runner"),
    env: { ...environment, VERSION: "1.0.1", MESSAGE: "refreshes the game data", PATHS: "data.js", EXTRA_TAGS: "" },
    encoding: "utf8"
  });
  assert.equal(release.status, 0, release.stderr);
  assert.equal(git("seed", "ls-remote", "--tags", "origin", "v1.0.1").length > 0, true);
  git("seed", "fetch", "--quiet", "origin");
  git("seed", "merge-base", "--is-ancestor", feature, "origin/develop");
  git("seed", "merge-base", "--is-ancestor", "origin/main", "origin/develop");
});

test("a hotfix lands on main when a release was pushed there after the job checked out", function hotfixAfterARelease() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hotfix-release-"));
  TEMPORARY_FOLDERS.push(root);
  const environment = isolatedEnvironment(root);
  const remote = path.join(root, "remote.git");
  function git(folder: string, ...args: string[]): string {
    const result = spawnSync("git", args, { cwd: path.join(root, folder), env: environment, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  }
  spawnSync("git", ["init", "--quiet", "--bare", remote], { env: environment });
  spawnSync("git", ["clone", "--quiet", remote, path.join(root, "seed")], { env: environment });
  git("seed", "switch", "--quiet", "-c", "main");
  git("seed", "commit", "--quiet", "--allow-empty", "-m", "starts");
  git("seed", "branch", "develop");
  git("seed", "push", "--quiet", "origin", "main", "develop");
  spawnSync("git", ["clone", "--quiet", "--branch", "main", remote, path.join(root, "runner")], { env: environment });
  git("seed", "commit", "--quiet", "--allow-empty", "-m", "merges release/1.1.0 into main");
  git("seed", "push", "--quiet", "origin", "main");
  const released = git("seed", "rev-parse", "HEAD");
  fs.writeFileSync(path.join(root, "runner", "data.js"), "refreshed\n");
  const release = spawnSync(bashCommand(), ["--noprofile", "--norc", "-eo", "pipefail", "-c", actionScript()], {
    cwd: path.join(root, "runner"),
    env: { ...environment, VERSION: "1.1.1", MESSAGE: "refreshes the game data", PATHS: "data.js", EXTRA_TAGS: "addon-v0.9.1" },
    encoding: "utf8"
  });
  assert.equal(release.status, 0, release.stderr);
  git("seed", "fetch", "--quiet", "--tags", "origin");
  git("seed", "merge-base", "--is-ancestor", released, "origin/main");
  assert.equal(git("seed", "rev-parse", "v1.1.1^{commit}"), git("seed", "rev-parse", "origin/main"));
  assert.equal(git("seed", "rev-parse", "addon-v0.9.1^{commit}"), git("seed", "rev-parse", "origin/main"));
  git("seed", "merge-base", "--is-ancestor", "origin/main", "origin/develop");
});
