import fs from "node:fs";
import path from "node:path";

function accountFolders(wowFolder: string): string[] {
  const candidates = [path.join(wowFolder, "WTF", "Account"), path.join(wowFolder, "_forever_", "WTF", "Account")];
  return candidates.filter(function exists(folder) {
    return fs.existsSync(folder);
  });
}

export function newestSaveFile(wowFolder: string, fileName: string): string | null {
  let newest: string | null = null;
  for (const accounts of accountFolders(wowFolder)) {
    for (const account of fs.readdirSync(accounts)) {
      const file = path.join(accounts, account, "SavedVariables", fileName);
      if (fs.existsSync(file) && (newest === null || fs.statSync(file).mtimeMs > fs.statSync(newest).mtimeMs)) {
        newest = file;
      }
    }
  }
  return newest;
}
