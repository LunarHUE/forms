import type { WebSubmitHandler } from "./submission/handle-submit.js";

// Like PlatformAbortSignal, use the consumer's platform types without requiring DOM in core.
type Platform<K extends string, Fallback> = typeof globalThis extends Record<K, { prototype: infer T }> ? T : Fallback;
type Upload = Platform<"File", { readonly name: string }>;
interface Entries<T> {
  get(key: string): T | null;
  getAll(key: string): T[];
  has(key: string): boolean;
}
type Data = Platform<"FormData", Entries<string | Upload>>;
type Source = Data | Platform<"URLSearchParams", Entries<string>>;
declare const FormData: new (form: object, submitter?: object | null) => Data;

export type Reader<T> = (data: Source, key: string) => T;

/** Read only declared names. Each reader decides how to handle missing and repeated entries. */
export function parseForm<Values extends Record<string, unknown>>(fields: { [K in keyof Values]: Reader<Values[K]> }) {
  const entries = Object.entries<Reader<unknown>>(fields);
  return (data: Source): Values => {
    // Each own string key receives exactly its reader's return value.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return Object.fromEntries(entries.map(([key, read]) => [key, read(data, key)])) as Values;
  };
}

/** First text value. An empty string is a submitted value. */
export function text(fallback = ""): Reader<string> {
  return (data, key) => {
    const value = data.get(key);
    return typeof value === "string" ? value : fallback;
  };
}

/** Missing or blank uses the fallback. Malformed or unsafe integers stay undefined. */
export function integer(fallback?: number): Reader<number | undefined> {
  return (data, key) => {
    const value = data.get(key);
    if (value === null || value === "") return fallback;
    if (typeof value !== "string" || !/^[+-]?\d+$/.test(value)) return undefined;
    const n = Number(value);
    return Number.isSafeInteger(n) ? n : undefined;
  };
}

/** A checkbox submits its name only when checked, regardless of its value. */
export function checkbox(): Reader<boolean> {
  return (data, key) => data.has(key);
}

/** All text entries in submission order, including duplicates. */
export function multiple(): Reader<string[]> {
  return (data, key) => data.getAll(key).filter((value): value is string => typeof value === "string");
}

/** An empty file input sends a file with no name. A named zero-byte file counts. */
export function file(): Reader<Upload | undefined> {
  return (data, key) => {
    const value = data.get(key);
    return value && typeof value !== "string" && value.name ? value : undefined;
  };
}

/** Intercept a form's own submit event and include the button that submitted it. */
export function handleFormData(save: (data: Data) => void): WebSubmitHandler {
  return (event) => {
    if (!event.currentTarget || event.target !== event.currentTarget) return;
    event.preventDefault();
    // React wraps the submit event and delegates it above the form.
    const { submitter }: { submitter?: object | null } = event.nativeEvent ?? event;
    save(new FormData(event.currentTarget, submitter));
  };
}
