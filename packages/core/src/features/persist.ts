import { hasOwn, isPlainObject, own } from "../internal/equality.js";
import { restoreOrigin } from "../internal/restore-origin.js";
import type { Connection } from "./connection.js";
import { feature, type FeatureContext } from "./feature.js";
import type { AnySnapshot, OriginJournal } from "./journal.js";

/** The part of `Storage` that `persist` uses. `localStorage` and `sessionStorage` fit. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** What `persist` takes: the storage key, or the key and the storage. */
export interface PersistOptions {
  /** The key the value is saved under. */
  readonly key: string;
  /** Where the value is saved. Defaults to `localStorage` where there is one. */
  readonly storage?: StorageLike | undefined;
}

/** What `persist` needs of the form it writes to. Any form from the mount functions fits. */
export interface PersistForm {
  get(this: void): Pick<AnySnapshot, "values">;
  // `never`, since a form's own keys and values are narrower than any wide type here.
  field(this: void, key: never): {
    readonly setValue: (this: void, value: never, options: { readonly replace: true; readonly edited: false }) => void;
  };
}

// Core has no DOM types, so this declares the platform globals it uses.
declare const localStorage: StorageLike | undefined;
declare const setTimeout: (fn: () => void) => unknown;
declare const scheduler: { postTask?(fn: () => void, options: { readonly priority: "background" }): unknown } | undefined;

function whenIdle(task: () => void): void {
  if (typeof scheduler !== "undefined" && scheduler.postTask) scheduler.postTask(task, { priority: "background" });
  else setTimeout(task);
}

function defaultStorage(): StorageLike | undefined {
  try {
    // Reading the global throws where storage is blocked.
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** Returns the `start` of the form's connection resource. */
function createPersistence(journal: OriginJournal, form: PersistForm, { key, storage }: PersistOptions, fields?: object): () => () => void {
  const initial = form.get().values;
  // The values that need no save. A reset can bring back this very object, so a draft clears it.
  let saved: object | undefined = initial;
  // Set while connected.
  let target: StorageLike | undefined;
  let restored = false;
  let due = false;

  const save = () => {
    const { values } = form.get();
    if (!target || values === saved) return;
    try {
      target.setItem(key, JSON.stringify(values));
      saved = values;
    } catch {
      // Full or blocked storage. The next write or disconnect tries again.
    }
  };

  const schedule = () => {
    if (due || form.get().values === saved) return;
    due = true;
    // Not cancelled by a disconnect. That saves at once, which leaves this nothing to do.
    whenIdle(() => {
      due = false;
      save();
    });
  };

  const restore = (box: StorageLike) => {
    let text: string | null;
    try {
      text = box.getItem(key);
    } catch {
      // Blocked storage. What it holds may be fine, so it stays.
      return;
    }
    if (text === null) return;
    const before = form.get().values;
    let written = false;
    try {
      const value: unknown = JSON.parse(text);
      if (!isPlainObject(value)) throw new TypeError("The saved value isn't an object.");
      saved = undefined;
      journal.runAs(restoreOrigin, () => {
        for (const [name, item] of Object.entries(value)) {
          // Only a declared fieldset tells us which optional fields still belong to the form.
          if (fields && !hasOwn(fields, name)) continue;
          // Changed before the form was connected, so newer than what was saved.
          if (!Object.is(own(before, name), own(initial, name))) continue;
          // Nothing checks that a saved value still has the field's type.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          form.field(name as never).setValue(item as never, { replace: true, edited: false });
        }
        written = true;
      });
    } catch (error) {
      // The commit was done, so a listener threw.
      if (written) throw error;
      saved = initial;
      try {
        box.removeItem(key);
      } catch {
        // Blocked storage. The form goes on without it.
      }
    }
  };

  return () => {
    // Not in setup, since a server only mounts the form and some have the global too.
    const box = storage ?? defaultStorage();
    if (!box) return () => {};
    target = box;
    const unsubscribe = journal.subscribe(schedule);
    const stop = () => {
      save();
      target = undefined;
      unsubscribe();
    };
    if (!restored) {
      restored = true;
      try {
        restore(box);
      } catch (error) {
        stop();
        throw error;
      }
    }
    // What was written while nothing listened.
    schedule();
    return stop;
  };
}

/**
 * Saves the form's values as JSON in `storage` under a key once the page is
 * idle after a write. On the first `connect` it writes the saved values back.
 * It takes the form, and finds the journal and the connection by name:
 *
 * ```ts
 * const { form } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form) => pipe(plan, journal(), connection(), persist(form, "draft")),
 * });
 * form.connection.connect();
 * ```
 *
 * Pass `{ key: "draft", storage: sessionStorage }` for other storage than
 * `localStorage`. It doesn't touch storage until the form is connected, so a
 * server and the render that hydrates show the defaults.
 *
 * - **Restoring.** All fields change in one commit that isn't a user edit, so
 *   none is touched and user errors stay. They are dirty where they differ from
 *   the baseline. A field that changed before the first `connect` keeps its
 *   value, and so does one that the saved values don't have. A later `connect`
 *   restores nothing.
 * - **Saving.** Many writes make one save. A disconnect, or disposing the form,
 *   saves at once what is still waiting. Edits made while disconnected are
 *   saved after the next `connect`.
 * - **Failures.** Storage that is missing, blocked or full never breaks the
 *   form. A saved value that doesn't parse, isn't an object or that the form
 *   refuses is removed, and the form keeps its values. When a listener throws
 *   on the restored values, they stay and `connect` throws its error.
 * - **History.** `history` doesn't record the restored values as a step. Edits
 *   from before and after them can be undone, and what that leaves is saved.
 *   Connect outside `run`, since a `run` that also writes something else is one
 *   step with the restored values in it.
 */
export const persist = /* @__PURE__ */ feature({
  name: "persist",
  requires: ["journal", "connection"],
  setup(
    { form: { journal, connection }, onCleanup }: FeatureContext<{ journal: OriginJournal; connection: Connection }>,
    form: PersistForm,
    options: string | PersistOptions,
    fields?: object,
  ): void {
    onCleanup(connection.add(createPersistence(journal, form, typeof options === "string" ? { key: options } : options, fields)));
  },
});
