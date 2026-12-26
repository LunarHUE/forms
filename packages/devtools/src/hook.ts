import type { AnyFormStore, PluginContext, Submission, WriteRecord } from "@lunarhue/forms-core";

// The contract between the collector (`devtools()`) and the panel. The
// collector writes it, the panel reads it. It lives on
// `globalThis[Symbol.for("lunarhue.forms.devtools")]`, so a panel or an
// extension can find it without importing this package. It is private: the
// package doesn't export these types, and `version` changes when a member
// changes meaning.

/** Where the hook lives on `globalThis`. */
export const hookKey: unique symbol = Symbol.for("lunarhue.forms.devtools");

/** The most writes and submissions a form keeps. Older ones drop off. */
export const logCap = 500;

/** A list that keeps the newest `cap` items. */
export interface Ring<T> {
  readonly cap: number;
  /** Oldest first. */
  readonly items: readonly T[];
  /** Adds `item` last, dropping the oldest when the ring is full. */
  push(item: T): void;
  clear(): void;
}

/** One committed write, as the form's `sync` `onWrite` got it. */
export interface LoggedWrite {
  /** From the form's counter, which writes and submissions share. */
  readonly seq: number;
  /** `Date.now()` when the write was logged. */
  readonly at: number;
  readonly record: WriteRecord;
}

/**
 * One submission. `"open"` until `onSubmitted` says how it ended, or
 * `"aborted"` when a reset of the whole form ended it first, which calls no
 * hook of its own.
 */
export interface LoggedSubmission {
  readonly seq: number;
  status: Submission<unknown>["status"] | "open" | "aborted";
}

/** A form store with `devtools()` installed that has listeners now. */
export interface FormEntry {
  readonly store: AnyFormStore<unknown>;
  /** The plugin context from the store's `setup`. */
  readonly ctx: PluginContext;
  /** The plugin's `enabled` option as a function. */
  readonly enabled: () => boolean;
  /** The plugin's `onDisable` option. The panel offers "Turn off devtools" when it is set. */
  readonly onDisable: (() => void) | undefined;
  /** `"react"`, `"solid"` and so on, from the first element event for this store. Undefined until one arrives. */
  adapter: string | undefined;
  /** Writes logged while the hook is on. Cleared when it goes off. */
  readonly writes: Ring<LoggedWrite>;
  /** The `seq` of the last write at each stable path, keyed by `JSON.stringify(path)`. */
  readonly lastWrite: Map<string, number>;
  /** Submissions started while the hook is on. Cleared when it goes off. */
  readonly submissions: Ring<LoggedSubmission>;
}

/** What a logged transaction has, as the form's `journal` delivers it. */
export interface MountedTransaction {
  /** The form's snapshots around the commit. */
  readonly before: object;
  readonly after: object;
  readonly patches: readonly {
    /** The part of the snapshot, such as `values` or `touched`. */
    readonly member: string;
    /** The top-level field. */
    readonly key: string;
    readonly before: unknown;
    readonly after: unknown;
  }[];
  /** Which feature made it, if one said so. An object to compare, not to read. */
  readonly origin?: object | undefined;
}

/** One commit of a mounted form. */
export interface LoggedTransaction {
  /** From the form's counter, which transactions and submissions share. */
  readonly seq: number;
  /** `Date.now()` when it was logged. */
  readonly at: number;
  readonly transaction: MountedTransaction;
}

/** How a submission can end, as a mounted form's status has it. */
type MountedOutcome = "invalid" | "cancelled" | "rejected" | "failed" | "succeeded";

/**
 * One submission of a mounted form. `"aborted"` when a reset, a `cancel` or
 * disposing the form ended it, which its status shows only as idle.
 * `"unseen"` when a listener called earlier had already submitted again, so
 * the log never got the outcome.
 */
export interface MountedSubmission {
  readonly seq: number;
  status: "open" | "aborted" | "unseen" | MountedOutcome;
}

/** What the devtools read of a mounted form. Any form from core's mount functions fits. */
export interface MountedSource {
  get(this: void): object;
  readonly status: {
    subscribe(this: void, listener: (state: { readonly status: "idle" | "submitting" | MountedOutcome }) => void): () => void;
  };
}

/** A connected 0.3 form with `mountedDevtools`. */
export interface MountedEntry {
  readonly form: MountedSource;
  /** The `enabled` option as a function. The form logs while it reads true, whatever the hook's `on` is. */
  readonly enabled: () => boolean;
  /** Kept over a disconnect. Cleared when `enabled` reads false. */
  readonly transactions: Ring<LoggedTransaction>;
  readonly submissions: Ring<MountedSubmission>;
}

export interface Hook {
  readonly version: 1;
  /**
   * The registered forms, by a number unique on the page. A store registers
   * when it gets its first listener and leaves when it loses its last, so a
   * store a server render or a thrown-away render made never shows.
   */
  readonly forms: Map<number, FormEntry>;
  /**
   * The connected 0.3 forms, with ids that `forms` doesn't use either. Apart
   * from `forms`, since the panel reads a 0.2 store from each of those. The
   * first mounted form adds it, because the hook may come from a copy of the
   * package that doesn't know it. Such a hook doesn't notify about them.
   */
  mounted?: Map<number, MountedEntry>;
  /** Imports the panel. `devtools()` sets it, so without a 0.2 form there is none. */
  loadPanel?: () => Promise<{ readonly mount: (hook: Hook) => () => void }>;
  /** True while any entry of `forms` read true from `enabled()`. The panel is mounted while it is. */
  on: boolean;
  /**
   * Reads every entry's `enabled()` now and turns the hook on or off. The
   * collector calls it on register and unregister, after each sync write
   * batch, and from `syncDevtools()`.
   */
  sync(): void;
  /** Calls `listener` when a form of either map registers or leaves and when `on` changes. Returns the function that unsubscribes. */
  subscribe(listener: () => void): () => void;
  /** The connected elements a ref recorded for `key`: a field handle, or a store for its `<form>` element. */
  elementsOf(key: object): Element[];
  /** The field handle or store a ref recorded `element` for. */
  keyOf(element: Element): object | undefined;
}

/** Makes an empty ring that keeps the newest `cap` items. */
export function ring<T>(cap: number): Ring<T> {
  const items: T[] = [];
  return {
    cap,
    items,
    push(item) {
      items.push(item);
      if (items.length > cap) items.shift();
    },
    clear() {
      items.length = 0;
    },
  };
}
