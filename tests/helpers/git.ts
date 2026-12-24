import { after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TEMPORARY_FOLDERS: string[] = [];

after(function removeTemporaryFolders() {
  for (const folder of TEMPORARY_FOLDERS) {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

export function temporaryFolder(prefix: string): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  TEMPORARY_FOLDERS.push(folder);
  return folder;
}

export function isolatedGitEnvironment(root: string): NodeJS.ProcessEnv {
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
