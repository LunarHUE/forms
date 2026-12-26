/** A store seen as one value, as both the 0.2 plugin and the mounted form's `bind` take it. */
export interface OutsideStore<T> {
  get(this: void): T;
  /** A property, so that TypeScript checks what it takes strictly. */
  readonly set: (this: void, value: T) => void;
  subscribe(this: void, listener: () => void): () => void;
}
