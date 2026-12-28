import type { FormResetOptions, WriteOptions } from "../handle.js";
import { hasOwn } from "../internal/equality.js";
import type { CheckMark, CheckPart, FirstChecks, FormKey, FormState } from "../internal/form-state.js";
import type { ValidateTiming } from "../validator.js";
import type { EditSelector } from "./dependencies.js";

/** The writes of one form that decide when its fields are checked. */
export interface TimedWrites<V> {
  /**
   * Writes the value and checks it in one commit, along with the fields that
   * depend on it. Only fields that had their first check are checked. A user
   * edit is the first check with `on: "input"`. With `edited: false` it isn't.
   * Does nothing when the value is the same by `Object.is`.
   */
  edit<K extends FormKey<V>>(this: void, key: K, value: V[K], options?: WriteOptions): void;
  /** Marks the field touched. With `on: "blur"`, also gives it its first check. */
  blur(this: void, key: FormKey<V>): void;
  /** The form's own `reset`. Every field waits for its first check again. */
  reset(this: void, options?: FormResetOptions<V>): void;
  /**
   * The form's own `run`, for several of these calls in one commit. When `fn`
   * throws, it also takes back which fields had their first check.
   */
  run<T>(this: void, fn: () => T): T;
}

/** What a timing needs of a form's state. */
export type TimedForm<V> = Pick<FormState<V>, "get" | "run" | "update" | "setValue" | "setTouched" | "reset" | "aside">;

/** Records the first check of `keys`, each with the mark of its latest check. Copies, so that a rollback has the old record. */
export function markChecked({ aside }: Pick<TimedForm<never>, "aside">, keys: readonly (string | CheckMark | CheckPart)[], mark?: CheckMark): void {
  const next = new Map(aside.current);
  for (const key of keys) next.set(key, mark);
  aside.current = next;
}

/** The parts of the field at `key` that had their first check. None once the whole field had it. */
export const partsOf = (checks: FirstChecks | undefined, key: string): readonly CheckPart[] =>
  [...(checks?.keys() ?? [])].filter((entry): entry is CheckPart => typeof entry === "object" && "path" in entry && entry.path()[0] === key);

/** Times the writes. `check` is called inside their commit, for fields that had their first check. `edited` tells an edit from a blur. */
export function createTimedWrites<V, Key extends string>(
  form: TimedForm<V>,
  fields: Readonly<Record<Key, unknown>>,
  { on = "blur", affected, check }: {
    readonly on?: ValidateTiming | undefined;
    readonly affected?: EditSelector<FormKey<V>, Key> | undefined;
    readonly check: (keys: readonly Key[], edited?: boolean) => void;
  },
): TimedWrites<V> {
  const { aside: checked, run, reset } = form;

  const isDeclared = (key: string): key is Key => hasOwn(fields, key);

  return {
    run,
    reset,
    edit(key, value, options) {
      run(() => {
        const { values } = form.get();
        form.setValue(key, value, options);
        if (form.get().values === values) return;
        // This runs on every keystroke, so it copies the record only to add a field.
        if (on === "input" && options?.edited !== false && isDeclared(key) && !checked.current?.has(key)) {
          markChecked(form, [key]);
        }
        const names: readonly string[] = affected ? affected([key]) : [key];
        const keys = names.filter((name): name is Key => isDeclared(name) && checked.current?.has(name) === true);
        if (keys.length > 0) check(keys, true);
      });
    },
    blur(key) {
      run(() => {
        form.setTouched(key);
        if (on !== "blur" || !isDeclared(key) || checked.current?.has(key)) return;
        markChecked(form, [key]);
        check([key]);
      });
    },
  };
}
