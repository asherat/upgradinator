import fs from "node:fs";
import path from "node:path";

export type WagoRow = Record<string, string>;

export const ROOT = path.join(import.meta.dirname, "..");
const TABLE_DIRECTORY = path.join(ROOT, "data", "cache", "wago");
export const WAGO_HOST = "https://wago.tools";
const WAGO_PRODUCT = "wowf";
const USER_AGENT = "upgradinator-data-builder";
const REQUEST_PAUSE_MILLISECONDS = 300;
const RATE_LIMIT_PAUSE_MILLISECONDS = 5000;
const MAX_ATTEMPTS = 6;

export function wait(milliseconds: number): Promise<void> {
  return new Promise(function resolveLater(resolve) {
    setTimeout(resolve, milliseconds);
  });
}

export async function download(url: string): Promise<Buffer> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    await wait(REQUEST_PAUSE_MILLISECONDS);
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (response.status === 429) {
      await wait(RATE_LIMIT_PAUSE_MILLISECONDS * (attempt + 1));
      continue;
    }
    if (!response.ok) {
      throw new Error("Download failed with " + response.status + ": " + url);
    }
    return Buffer.from(await response.arrayBuffer());
  }
  throw new Error("Still rate limited after " + MAX_ATTEMPTS + " attempts: " + url);
}

export interface WagoBuild {
  version: string;
  is_bgdl?: boolean;
}

function isReleased(build: WagoBuild): boolean {
  return !build.is_bgdl;
}

export async function wagoBuilds(): Promise<WagoBuild[]> {
  const builds: Record<string, WagoBuild[]> = JSON.parse((await download(WAGO_HOST + "/api/builds")).toString("utf8"));
  return builds[WAGO_PRODUCT].filter(isReleased);
}

export async function latestBuild(): Promise<string> {
  return (await wagoBuilds())[0].version;
}

function csvRecords(text: string): string[][] {
  const records: string[][] = [];
  let record: string[] = [];
  let value = "";
  let isQuoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (isQuoted) {
      if (character === "\"" && text[index + 1] === "\"") {
        value += "\"";
        index += 1;
      } else if (character === "\"") {
        isQuoted = false;
      } else {
        value += character;
      }
    } else if (character === "\"") {
      isQuoted = true;
    } else if (character === ",") {
      record.push(value);
      value = "";
    } else if (character === "\n") {
      record.push(value.replace(/\r$/, ""));
      records.push(record);
      record = [];
      value = "";
    } else {
      value += character;
    }
  }
  if (value !== "" || record.length > 0) {
    record.push(value.replace(/\r$/, ""));
    records.push(record);
  }
  return records;
}

function refuseMissingColumn(_columns: object, column: string | symbol): void {
  if (typeof column === "string") {
    throw new Error("The game files have no column " + column + ".");
  }
}

const ONLY_KNOWN_COLUMNS = new Proxy({}, { get: refuseMissingColumn });

export function parseCsv(text: string): WagoRow[] {
  const records = csvRecords(text);
  if (records.length < 2 || text.startsWith("<")) {
    throw new Error("wago.tools gave a table without rows: " + text.slice(0, 80));
  }
  const header = records[0];
  const rows: WagoRow[] = [];
  for (const values of records.slice(1)) {
    const row: WagoRow = Object.create(ONLY_KNOWN_COLUMNS);
    for (let index = 0; index < header.length; index += 1) {
      row[header[index]] = values[index];
    }
    rows.push(row);
  }
  return rows;
}

export function rowsById(rows: WagoRow[], key: string): Map<string, WagoRow> {
  const byId = new Map<string, WagoRow>();
  for (const row of rows) {
    byId.set(row[key], row);
  }
  return byId;
}

export function namesById(rows: WagoRow[], nameField: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of rows) {
    names.set(row.ID, row[nameField]);
  }
  return names;
}

export async function wagoTable(tableName: string, build: string): Promise<WagoRow[]> {
  const cacheFile = path.join(TABLE_DIRECTORY, build, tableName + ".csv");
  if (fs.existsSync(cacheFile)) {
    return parseCsv(fs.readFileSync(cacheFile, "utf8"));
  }
  const text = String(await download(WAGO_HOST + "/db2/" + tableName + "/csv?build=" + build));
  const rows = parseCsv(text);
  fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
  fs.writeFileSync(cacheFile, text);
  return rows;
}
