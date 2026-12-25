export interface FakeFile {
  kind: "file";
  lastModified: number;
  text(): Promise<string>;
}

interface FakeFileEntry {
  kind: "file";
  name: string;
}

export interface FakeFolder {
  kind: "directory";
  name: string;
  permission: string;
  permissionRequests: number;
  queryPermission(): Promise<string>;
  requestPermission(): Promise<string>;
  getDirectoryHandle(childName: string): Promise<FakeFolder>;
  getFileHandle(childName: string): Promise<{ getFile(): Promise<FakeFile> }>;
  values(): AsyncGenerator<FakeFolder | FakeFileEntry>;
}

export const FAKE_FILE_TIME = 1700000000000;

export function notFound(): Error {
  const error = new Error("not found");
  error.name = "NotFoundError";
  return error;
}

export function fakeFile(contents: string, lastModified?: number): FakeFile {
  return {
    kind: "file",
    lastModified: lastModified ?? FAKE_FILE_TIME,
    text: async function text() {
      return contents;
    }
  };
}

export function fakeFolder(name: string, children: Record<string, FakeFile | FakeFolder>): FakeFolder {
  const folder: FakeFolder = {
    kind: "directory",
    name: name,
    permission: "granted",
    permissionRequests: 0,
    queryPermission: async function queryPermission() {
      return folder.permission;
    },
    requestPermission: async function requestPermission() {
      folder.permissionRequests += 1;
      return folder.permission;
    },
    getDirectoryHandle: async function getDirectoryHandle(childName: string) {
      const child = children[childName];
      if (!child || child.kind !== "directory") {
        throw notFound();
      }
      return child;
    },
    getFileHandle: async function getFileHandle(childName: string) {
      const child = children[childName];
      if (!child || child.kind !== "file") {
        throw notFound();
      }
      return {
        getFile: async function getFile() {
          return { kind: child.kind, lastModified: child.lastModified, text: child.text };
        }
      };
    },
    values: async function* values() {
      for (const childName of Object.keys(children)) {
        const child = children[childName];
        if (child.kind === "directory") {
          yield child;
        } else {
          yield { kind: child.kind, name: childName };
        }
      }
    }
  };
  return folder;
}

export function asHandle(folder: FakeFolder | null): FileSystemDirectoryHandle {
  return folder as unknown as FileSystemDirectoryHandle;
}
