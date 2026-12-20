import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { WOW_FOLDER } from "../web/src/wow-folder.ts";

const PUBLIC_DATA = path.join(import.meta.dirname, "..", "web", "public", "data");

function fileHandle(full: string, name: string): unknown {
  return {
    kind: "file",
    name: name,
    async getFile() {
      const stat = fs.statSync(full);
      return { name: name, lastModified: stat.mtimeMs, async text() { return fs.readFileSync(full, "utf8"); } };
    }
  };
}

function requireChild(full: string, child: string, wantsDirectory: boolean): string {
  const next = path.join(full, child);
  if (!fs.existsSync(next) || fs.statSync(next).isDirectory() !== wantsDirectory) {
    throw new DOMException(child + " not found", "NotFoundError");
  }
  return next;
}

function directoryHandle(full: string, name: string): unknown {
  return {
    kind: "directory",
    name: name,
    async queryPermission() { return "granted"; },
    async requestPermission() { return "granted"; },
    async getDirectoryHandle(child: string) {
      return directoryHandle(requireChild(full, child, true), child);
    },
    async getFileHandle(child: string) {
      return fileHandle(requireChild(full, child, false), child);
    },
    async *values() {
      for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
        const next = path.join(full, entry.name);
        if (entry.isDirectory()) {
          yield directoryHandle(next, entry.name);
        } else {
          yield fileHandle(next, entry.name);
        }
      }
    }
  };
}

export function readFromLocalFolder(wowFolder: string): void {
  WOW_FOLDER.loadHandle = async function localHandle() {
    return directoryHandle(wowFolder, path.basename(wowFolder)) as FileSystemDirectoryHandle;
  };
}

export function runDataScripts(fileNames: string[]): void {
  for (const fileName of fileNames) {
    vm.runInThisContext(fs.readFileSync(path.join(PUBLIC_DATA, fileName), "utf8"), { filename: fileName });
  }
}
