const RESERVED_WORDS = ["and", "break", "do", "else", "elseif", "end", "false", "for", "function", "goto", "if", "in", "local", "nil", "not", "or", "repeat", "return", "then", "true", "until", "while"];

function luaKey(key: string): string {
  if (/^(0|[1-9]\d*)$/.test(key)) {
    return "[" + key + "]";
  }
  if (/^[A-Za-z_]\w*$/.test(key) && RESERVED_WORDS.indexOf(key) === -1) {
    return key;
  }
  return "[" + JSON.stringify(key) + "]";
}

function luaFields(source: object): string[] {
  return Object.entries(source).filter(function hasValue(entry) {
    return entry[1] !== undefined && entry[1] !== null;
  }).map(function fieldText(entry) {
    return luaKey(entry[0]) + "=" + luaText(entry[1]);
  });
}

export function luaText(value: unknown): string {
  if (Array.isArray(value)) {
    if (value.includes(null) || value.includes(undefined)) {
      throw new Error("A list with gaps can't go to Lua: " + JSON.stringify(value));
    }
    return "{" + value.map(luaText).join(",") + "}";
  }
  if (typeof value === "object" && value !== null) {
    return "{" + luaFields(value).join(",") + "}";
  }
  return JSON.stringify(value);
}
