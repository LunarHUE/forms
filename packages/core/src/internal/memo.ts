interface Cache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): unknown;
}

/** Wraps `make` so that it runs once for each key. `made` keeps what it returned, which is never undefined. */
export const memo =
  <K, V extends object>(made: Cache<K, V>, make: (key: K) => V) =>
  (key: K): V => {
    let value = made.get(key);
    if (!value) made.set(key, (value = make(key)));
    return value;
  };
