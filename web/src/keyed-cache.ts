export interface KeyedCache<T, Key = number> {
  inputs: unknown[];
  entries: Map<Key, T>;
}

const caches: KeyedCache<unknown, unknown>[] = [];

export function keyedCache<T, Key = number>(): KeyedCache<T, Key> {
  const cache: KeyedCache<T, Key> = { inputs: [], entries: new Map() };
  caches.push(cache as unknown as KeyedCache<unknown, unknown>);
  return cache;
}

function hasSameInputs<T, Key>(cache: KeyedCache<T, Key>, inputs: unknown[]): boolean {
  return inputs.length === cache.inputs.length && inputs.every(function isUnchanged(input, position) {
    return input === cache.inputs[position];
  });
}

export function entriesFor<T, Key>(cache: KeyedCache<T, Key>, inputs: unknown[]): Map<Key, T> {
  if (!hasSameInputs(cache, inputs)) {
    cache.inputs = inputs;
    cache.entries = new Map();
  }
  return cache.entries;
}

export function forgetAllEntries(): void {
  for (const cache of caches) {
    cache.inputs = [];
    cache.entries = new Map();
  }
}
