import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const SOURCE = "web/src";
const PAGE_ENTRIES = ["main.ts", "gear.ts", "crafting.ts", "professions.ts", "tool-page.ts"];
const FILL_THE_STORE = ["state.ts", "addon.ts", "folder-data.ts"];
const TYPE_HUBS = ["types.ts", "legacy.ts"];
const IMPORT_PATTERN = /^\s*import\s+(type\s+)?([^"]*?)\s*(?:from\s+)?"([^"]+)";?\s*$/gm;

interface Import {
  target: string;
  typeOnly: boolean;
  names: string;
}

function sourceFiles(folder: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const full = path.posix.join(folder, entry.name);
    if (entry.isDirectory()) {
      files.push(...sourceFiles(full));
    } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".vue")) {
      files.push(full);
    }
  }
  return files;
}

function importsOf(file: string): Import[] {
  const imports: Import[] = [];
  for (const match of readFileSync(file, "utf8").matchAll(IMPORT_PATTERN)) {
    if (match[3].startsWith(".")) {
      imports.push({ target: path.posix.normalize(path.posix.join(path.posix.dirname(file), match[3])), typeOnly: match[1] !== undefined, names: match[2] });
    }
  }
  return imports;
}

const FILES = sourceFiles(SOURCE);
const IMPORTS = new Map<string, Import[]>(FILES.map(function withImports(file): [string, Import[]] {
  return [file, importsOf(file)];
}));

function relative(file: string): string {
  return file.slice(SOURCE.length + 1);
}

function layerOf(file: string): "ui" | "component" | "logic" {
  if (relative(file).startsWith("ui/")) {
    return "ui";
  }
  if (relative(file).startsWith("components/")) {
    return "component";
  }
  return "logic";
}

function isLogicModule(file: string): boolean {
  return layerOf(file) === "logic" && PAGE_ENTRIES.indexOf(relative(file)) === -1;
}

function breaks(rule: (file: string, imported: Import) => boolean): string[] {
  const found: string[] = [];
  for (const [file, imports] of IMPORTS) {
    for (const imported of imports) {
      if (rule(file, imported)) {
        found.push(relative(file) + " imports " + relative(imported.target));
      }
    }
  }
  return found;
}

test("every import in the source is one this test understands", function readsEveryImport() {
  for (const file of FILES) {
    const text = readFileSync(file, "utf8");
    const written = (text.match(/^\s*import\s/gm) || []).length;
    const read = [...text.matchAll(IMPORT_PATTERN)].length;
    assert.equal(read, written, relative(file) + " has an import this test can't read: keep each import on one line");
  }
});

test("logic never imports a view or a component: dependencies point down", function logicImportsNoUi() {
  assert.deepEqual(breaks(function isUpward(file, imported) {
    if (!isLogicModule(file) || layerOf(imported.target) === "logic") {
      return false;
    }
    return !(imported.typeOnly && TYPE_HUBS.indexOf(relative(file)) !== -1);
  }), []);
});

test("views never import components", function viewsImportNoComponents() {
  assert.deepEqual(breaks(function isViewToComponent(file, imported) {
    return layerOf(file) === "ui" && layerOf(imported.target) === "component" && !imported.typeOnly;
  }), []);
});

test("logic reads no state: only the store, the addon reader and the folder reader touch it", function logicReadsNoState() {
  assert.deepEqual(breaks(function readsState(file, imported) {
    return isLogicModule(file) && FILL_THE_STORE.indexOf(relative(file)) === -1 && relative(imported.target) === "state.ts" && !imported.typeOnly && /\bstate\b/.test(imported.names);
  }), []);
});

const CRAFTING_PAGE = "ui/crafting-page.ts";

function isProfessionView(file: string): boolean {
  return relative(file).startsWith("ui/profession-");
}

function valueTargets(file: string): string[] {
  return (IMPORTS.get(file) || []).filter(function isValue(imported) {
    return !imported.typeOnly;
  }).map(function targetOf(imported) {
    return imported.target;
  });
}

test("the crafting page and the professions page never import each other's views, and no component uses both", function pagesStayApart() {
  assert.deepEqual(breaks(function crossesPages(file, imported) {
    if (imported.typeOnly) {
      return false;
    }
    return (relative(file) === CRAFTING_PAGE && isProfessionView(imported.target)) || (isProfessionView(file) && relative(imported.target) === CRAFTING_PAGE);
  }), []);
  for (const file of FILES) {
    const targets = valueTargets(file);
    const usesBoth = targets.some(isProfessionView) && targets.map(relative).indexOf(CRAFTING_PAGE) !== -1;
    assert.equal(usesBoth, false, relative(file) + " imports views of both tool pages");
  }
});

function cycleFrom(file: string, trail: string[], done: Set<string>): string[] | null {
  if (trail.indexOf(file) !== -1) {
    return trail.slice(trail.indexOf(file)).concat([file]);
  }
  if (done.has(file)) {
    return null;
  }
  for (const imported of IMPORTS.get(file) || []) {
    if (!imported.typeOnly && IMPORTS.has(imported.target)) {
      const cycle = cycleFrom(imported.target, trail.concat([file]), done);
      if (cycle !== null) {
        return cycle;
      }
    }
  }
  done.add(file);
  return null;
}

test("no module imports itself through others", function noImportCycles() {
  const done = new Set<string>();
  for (const file of FILES) {
    const cycle = cycleFrom(file, [], done);
    assert.equal(cycle, null, "import cycle: " + (cycle || []).map(relative).join(" → "));
  }
});

test("no watchers, and no innerHTML with data", function noWatchersOrInnerHtml() {
  for (const file of FILES) {
    const text = readFileSync(file, "utf8");
    assert.doesNotMatch(text, /\bwatch(Effect)?\(/, relative(file) + " uses a watcher: use a computed or a function");
    assert.doesNotMatch(text, /innerHTML/, relative(file) + " uses innerHTML: build the DOM with createElement and textContent");
  }
});
