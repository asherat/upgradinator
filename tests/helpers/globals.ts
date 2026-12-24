import fs from "node:fs";
import vm from "node:vm";

const PUBLIC_DIRECTORY = new URL("../../web/public/", import.meta.url);
const CLASSIC_DATA = ["game-rules.js", "boss-drops.js", "data/dungeons.js", "data/race-bits.js", "zone-guide.js"];

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length(): number {
      return values.size;
    },
    key: function key(index: number): string | null {
      return Array.from(values.keys())[index] ?? null;
    },
    getItem: function getItem(key: string): string | null {
      return values.get(key) ?? null;
    },
    setItem: function setItem(key: string, value: string): void {
      values.set(key, String(value));
    },
    removeItem: function removeItem(key: string): void {
      values.delete(key);
    },
    clear: function clear(): void {
      values.clear();
    }
  };
}

export function runPublicScript(fileName: string): void {
  vm.runInThisContext(fs.readFileSync(new URL(fileName, PUBLIC_DIRECTORY), "utf8"), { filename: fileName });
}

const windowEvents = new EventTarget();

Object.assign(globalThis, {
  window: globalThis,
  localStorage: memoryStorage(),
  addEventListener: windowEvents.addEventListener.bind(windowEvents),
  removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents)
});
for (const fileName of CLASSIC_DATA) {
  runPublicScript(fileName);
}
