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

function actionScripts(): string[] {
  const scripts: string[] = [];
  for (const block of fs.readFileSync(ACTION, "utf8").split(/^ +run: \|\r?\n/m).slice(1)) {
    const lines = block.split(/\r?\n/);
    const end = lines.findIndex(function isAfterTheScript(line) {
      return !line.startsWith(SCRIPT_INDENT);
    });
    scripts.push(lines.slice(0, end).map(function withoutIndent(line) {
      return line.slice(SCRIPT_INDENT.length);
    }).join("\n"));
  }
  return scripts;
}

const [RELEASE_SCRIPT, PUBLISH_SCRIPT] = actionScripts();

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
  const release = spawnSync(bashCommand(), ["--noprofile", "--norc", "-eo", "pipefail", "-c", RELEASE_SCRIPT], {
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

test("a hotfix stops when a release was pushed to main after the job checked out, since its version and checks were for the older main", function hotfixAfterARelease() {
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
  const release = spawnSync(bashCommand(), ["--noprofile", "--norc", "-eo", "pipefail", "-c", RELEASE_SCRIPT], {
    cwd: path.join(root, "runner"),
    env: { ...environment, VERSION: "1.0.1", MESSAGE: "refreshes the game data", PATHS: "data.js", EXTRA_TAGS: "addon-v0.9.1" },
    encoding: "utf8"
  });
  assert.equal(release.status, 1);
  assert.match(release.stdout, /main moved since this job checked it out/);
  git("seed", "fetch", "--quiet", "--tags", "origin");
  assert.equal(git("seed", "rev-parse", "origin/main"), released);
  assert.equal(git("seed", "tag"), "");
});

function publishWith(answersAfter: number): { status: number | null; output: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hotfix-release-"));
  TEMPORARY_FOLDERS.push(root);
  const fakes = "sleep() { :; }\ngh() { echo \"gh $*\"; echo call >> calls; [ \"$(wc -l < calls)\" -ge " + answersAfter + " ]; }\n";
  const publish = spawnSync(bashCommand(), ["--noprofile", "--norc", "-eo", "pipefail", "-c", fakes + PUBLISH_SCRIPT], { cwd: root, encoding: "utf8" });
  return { status: publish.status, output: publish.stdout };
}

test("a released hotfix starts the deploy, trying again when GitHub doesn't answer", function startsTheDeploy() {
  const start = "gh workflow run pages.yml --ref main\n";
  assert.deepEqual(publishWith(1), { status: 0, output: start });
  assert.deepEqual(publishWith(3), { status: 0, output: start.repeat(3) });
  const failed = publishWith(4);
  assert.equal(failed.status, 1);
  assert.match(failed.output, /Run the Publish planner workflow by hand/);
});
