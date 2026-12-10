import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "./wago.ts";

interface PublicData extends Window {
  FOREVER_REPUTATIONS: Record<string, { id: number; side: string | null }>;
}

export const DATA_DIRECTORY = path.join(ROOT, "web", "public", "data");

export function dataGlobal<Name extends keyof PublicData>(text: string, name: Name): PublicData[Name] {
  const context = { window: {} as PublicData };
  vm.createContext(context);
  vm.runInContext(text, context);
  return context.window[name];
}

export function publicData<Name extends keyof PublicData>(fileName: string, name: Name): PublicData[Name] {
  return dataGlobal(fs.readFileSync(path.join(DATA_DIRECTORY, fileName), "utf8"), name);
}

export function writePublicData(fileName: string, globals: Record<string, unknown>): void {
  const lines: string[] = [];
  for (const name of Object.keys(globals)) {
    lines.push("window." + name + " = " + JSON.stringify(globals[name]) + ";\n");
  }
  fs.writeFileSync(path.join(DATA_DIRECTORY, fileName), lines.join(""));
}
