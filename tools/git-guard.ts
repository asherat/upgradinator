import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const GIT_FLOW: Record<string, { merge: RegExp; example: string }> = {
  develop: { merge: /^merges (feature\/\S+|(release|hotfix)\/\d+\.\d+\.\d+) into develop$/, example: "merges feature/<name>, release/X.Y.Z or hotfix/X.Y.Z into develop" },
  main: { merge: /^merges release\/\d+\.\d+\.\d+ into main$/, example: "merges release/X.Y.Z into main" }
};
const HOTFIX_MERGE = /^merges hotfix\/\S+ into develop$/;
const VERSION_TAG = /^refs\/tags\/v\d/;
const LOCAL_DEVELOP = "refs/heads/develop";
const NO_OBJECT = /^0+$/;
const LOCK_FILE = "release-lock";
const UNREADABLE_LOCK = "an unreadable lock";
const NEW_FEATURE_BRANCH = "git switch --no-track -c feature/<name> origin/develop";
const TAKE_LOCK = "node tools/git-guard.ts lock <feature or release branch>";

export interface PushedRef {
  localRef: string;
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

export interface Commit {
  subject: string;
  parents: string[];
}

export interface ReleaseLock {
  branch: string;
  since: string;
}

export interface PushFacts {
  lock: ReleaseLock | null;
  commitsBetween(remoteSha: string, localSha: string, firstParentOnly: boolean): Commit[] | null;
  commitOf(sha: string): string;
}

function isNotBlank(line: string): boolean {
  return line.trim() !== "";
}

function pushedRefOf(line: string): PushedRef {
  const [localRef, localSha, remoteRef, remoteSha] = line.trim().split(" ");
  return { localRef, localSha, remoteRef, remoteSha };
}

export function pushedRefsOf(input: string): PushedRef[] {
  return input.split(/\r?\n/).filter(isNotBlank).map(pushedRefOf);
}

function isReleasedBranch(name: string): boolean {
  return Object.hasOwn(GIT_FLOW, name);
}

function releasedBranchOf(ref: string): string | null {
  const name = ref.replace(/^refs\/heads\//, "");
  if (name !== ref && isReleasedBranch(name)) {
    return name;
  }
  return null;
}

function touchesReleasedBranch(ref: PushedRef): boolean {
  return releasedBranchOf(ref.remoteRef) !== null;
}

function isGitFlowMerge(branch: string, commit: Commit): boolean {
  return commit.parents.length > 1 && GIT_FLOW[branch].merge.test(commit.subject);
}

function isMainMerge(commit: Commit): boolean {
  return GIT_FLOW.main.merge.test(commit.subject);
}

function isHotfixMerge(commit: Commit): boolean {
  return HOTFIX_MERGE.test(commit.subject);
}

function isOwnCommit(commit: Commit): boolean {
  return commit.parents.length < 2;
}

function lockHolderProblems(mainline: Commit[], lock: ReleaseLock): string[] {
  const expected = "merges " + lock.branch + " into develop";
  return mainline.filter(function isSomeoneElses(commit) {
    return commit.subject !== expected && !isHotfixMerge(commit);
  }).map(function holderText(commit) {
    return lock.branch + " holds the release lock, so develop takes only \"" + expected + "\", not \"" + commit.subject + "\".";
  });
}

function leakedMainMerges(mainline: Commit[], ref: PushedRef, facts: PushFacts): string[] {
  if (mainline.some(isHotfixMerge)) {
    return [];
  }
  const leaked = (facts.commitsBetween(ref.remoteSha, ref.localSha, false) ?? []).filter(isMainMerge);
  if (leaked.length === 0) {
    return [];
  }
  return ["develop would take main's release merges (\"" + leaked[0].subject + "\"): start feature branches from origin/develop, not main."];
}

function releaseProblems(mainline: Commit[], ref: PushedRef, facts: PushFacts): string[] {
  const missingFromDevelop = facts.commitsBetween(LOCAL_DEVELOP, mainline[0].parents[1], false);
  if (missingFromDevelop === null || missingFromDevelop.length > 0) {
    return ["main takes only a release that develop holds too: merge the release branch into develop as well, and push develop, main and the tag together."];
  }
  const hotfixes = (facts.commitsBetween(LOCAL_DEVELOP, ref.remoteSha, false) ?? []).filter(isOwnCommit);
  if (hotfixes.length > 0) {
    return ["develop lacks a hotfix main has (\"" + hotfixes[0].subject + "\"): merge the hotfix branch into develop first."];
  }
  return [];
}

function tagProblems(sha: string, refs: PushedRef[], facts: PushFacts): string[] {
  const tagged = refs.some(function isItsVersionTag(other) {
    return VERSION_TAG.test(other.remoteRef) && facts.commitOf(other.localSha) === sha;
  });
  if (tagged) {
    return [];
  }
  return ["Push main together with its vX.Y.Z tag, in one atomic push."];
}

function mergeProblems(branch: string, ref: PushedRef, refs: PushedRef[], facts: PushFacts, lock: ReleaseLock): string[] {
  const mainline = facts.commitsBetween(ref.remoteSha, ref.localSha, true);
  if (mainline === null) {
    return ["Fetch first: origin's " + branch + " has commits this clone lacks."];
  }
  const strays = mainline.filter(function isStray(commit) {
    return !isGitFlowMerge(branch, commit);
  }).map(function strayText(commit) {
    return branch + " takes only git-flow merges (\"" + GIT_FLOW[branch].example + "\"), not \"" + commit.subject + "\".";
  });
  if (strays.length > 0) {
    return strays;
  }
  if (branch === "develop") {
    return lockHolderProblems(mainline, lock).concat(leakedMainMerges(mainline, ref, facts));
  }
  if (mainline.length === 0) {
    return [];
  }
  return releaseProblems(mainline, ref, facts).concat(tagProblems(ref.localSha, refs, facts));
}

function branchPushProblems(branch: string, ref: PushedRef, refs: PushedRef[], facts: PushFacts): string[] {
  if (NO_OBJECT.test(ref.localSha)) {
    return [branch + " is never deleted."];
  }
  if (ref.localRef !== "refs/heads/" + branch) {
    return ["Push " + branch + " from the local " + branch + " branch, which the finish-feature and release skills merge into in the main folder, not from " + ref.localRef + "."];
  }
  if (facts.lock === null) {
    return ["Pushing " + branch + " is the finish-feature and release skills' job and needs the release lock (" + TAKE_LOCK + ")."];
  }
  if (NO_OBJECT.test(ref.remoteSha)) {
    return [];
  }
  return mergeProblems(branch, ref, refs, facts, facts.lock);
}

export function pushProblems(refs: PushedRef[], facts: PushFacts): string[] {
  return refs.flatMap(function problemsOfRef(ref) {
    const branch = releasedBranchOf(ref.remoteRef);
    if (branch === null) {
      return [];
    }
    return branchPushProblems(branch, ref, refs, facts);
  });
}

export function commitProblems(branch: string | null, merging: boolean, lock: ReleaseLock | null, inMainFolder: boolean): string[] {
  if (branch === null) {
    return ["This is a detached HEAD: commit on a feature branch (" + NEW_FEATURE_BRANCH + ")."];
  }
  if (!isReleasedBranch(branch)) {
    if (!branch.startsWith("feature/") && !branch.startsWith("release/")) {
      return ["Commit on a feature or release branch, not " + branch + " (" + NEW_FEATURE_BRANCH + ")."];
    }
    return [];
  }
  if (!merging) {
    return ["Never commit on " + branch + ": commit on a feature branch (the finish-feature skill merges it) or a release branch."];
  }
  if (lock === null) {
    return ["Merging into " + branch + " is the finish-feature and release skills' job and needs the release lock (" + TAKE_LOCK + ")."];
  }
  if (!inMainFolder) {
    return ["Merge into " + branch + " only in the main folder (git -C <main folder> merge \u2026), as the finish-feature and release skills do."];
  }
  return [];
}

export function lockPath(commonDirectory: string): string {
  return path.join(commonDirectory, LOCK_FILE);
}

export function readLock(file: string): ReleaseLock | null {
  if (!fs.existsSync(file)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return { branch: UNREADABLE_LOCK, since: "an unknown time" };
  }
}

export function takeLock(file: string, branch: string, now: Date): ReleaseLock {
  const wanted: ReleaseLock = { branch, since: now.toISOString() };
  try {
    fs.writeFileSync(file, JSON.stringify(wanted), { flag: "wx" });
    return wanted;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
  const holder = readLock(file);
  if (holder === null) {
    return takeLock(file, branch, now);
  }
  return holder;
}

export function releaseLock(file: string, branch: string): string[] {
  const holder = readLock(file);
  if (holder === null) {
    return [];
  }
  if (holder.branch !== branch && holder.branch !== UNREADABLE_LOCK) {
    return [holder.branch + " holds the release lock, not " + branch + "."];
  }
  fs.rmSync(file);
  return [];
}

function gitOutput(args: string[]): string | null {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

function commitOfLine(line: string): Commit {
  const tab = line.indexOf("\t");
  return { parents: line.slice(0, tab).split(" ").filter(isNotBlank), subject: line.slice(tab + 1) };
}

function commitsBetween(remoteSha: string, localSha: string, firstParentOnly: boolean): Commit[] | null {
  const args = ["log", "--format=%P%x09%s"];
  if (firstParentOnly) {
    args.push("--first-parent");
  }
  const output = gitOutput(args.concat([remoteSha + ".." + localSha]));
  if (output === null) {
    return null;
  }
  return output.split("\n").filter(isNotBlank).map(commitOfLine);
}

function commitOf(sha: string): string {
  return gitOutput(["rev-parse", sha + "^{commit}"]) ?? "";
}

function repositoryCommonDirectory(): string {
  const commonDirectory = gitOutput(["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (commonDirectory === null) {
    throw new Error("Not in a git repository.");
  }
  return commonDirectory;
}

function repositoryLockFile(): string {
  return lockPath(repositoryCommonDirectory());
}

function refuse(problems: string[]): number {
  for (const problem of problems) {
    console.error("git-guard: " + problem);
  }
  if (problems.length > 0) {
    return 1;
  }
  return 0;
}

function checkCommit(hook: string): number {
  const branch = gitOutput(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (branch === null || !isReleasedBranch(branch)) {
    return refuse(commitProblems(branch, false, null, false));
  }
  const [gitDirectory, commonDirectory] = (gitOutput(["rev-parse", "--absolute-git-dir", "--path-format=absolute", "--git-common-dir"]) ?? "").split("\n");
  const merging = hook === "pre-merge-commit" || fs.existsSync(path.join(gitDirectory, "MERGE_HEAD"));
  const inMainFolder = path.resolve(gitDirectory) === path.resolve(commonDirectory);
  return refuse(commitProblems(branch, merging, readLock(lockPath(commonDirectory)), inMainFolder));
}

function checkPush(): number {
  const refs = pushedRefsOf(fs.readFileSync(0, "utf8"));
  if (!refs.some(touchesReleasedBranch)) {
    return 0;
  }
  const facts: PushFacts = { lock: readLock(repositoryLockFile()), commitsBetween, commitOf };
  return refuse(pushProblems(refs, facts));
}

function lockFor(branch: string): number {
  const holder = takeLock(repositoryLockFile(), branch, new Date());
  if (holder.branch === branch) {
    console.log("The release lock is yours, " + branch + ".");
    return 0;
  }
  return refuse([holder.branch + " has been releasing since " + holder.since + ". Wait until it's done."]);
}

function run(command: string, argument: string | undefined): number {
  if (command === "pre-commit" || command === "pre-merge-commit") {
    return checkCommit(command);
  }
  if (command === "pre-push") {
    return checkPush();
  }
  if (command === "lock" && argument !== undefined) {
    return lockFor(argument);
  }
  if (command === "unlock" && argument !== undefined) {
    return refuse(releaseLock(repositoryLockFile(), argument));
  }
  return refuse(["Use: node tools/git-guard.ts lock|unlock <feature or release branch>, or pre-commit, pre-merge-commit, pre-push from the hooks."]);
}

if (import.meta.main) {
  process.exitCode = run(process.argv[2], process.argv[3]);
}
