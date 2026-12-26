import type { WriteOptions } from "../handle.js";
import { hasOwn } from "../internal/equality.js";
import type { CheckMark, FormKey, FormState } from "../internal/form-state.js";
import type { FormResetOptions } from "../store.js";
import type { ValidateTiming } from "../validator.js";
import type { FieldInputs, FieldReads, SyncFieldRecord } from "./check.js";
import type { EditSelector } from "./dependencies.js";
import { validateFields, type ValidateFieldsOptions } from "./run.js";

export interface ValidationTimingOptions<V, S extends SyncFieldRecord> extends Pick<ValidateFieldsOptions<S>, "mapError"> {
  /** What first checks a field, as in 0.2. Defaults to `"blur"`. After that, every edit does. */
  readonly on?: ValidateTiming | undefined;
  /**
   * Picks what an edit checks again. Pass the result of `createEditSelector`
   * when a check reads other fields. Without it, an edit checks its own field.
   */
  readonly affected?: EditSelector<FormKey<V>, keyof S & string> | undefined;
}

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

/** The writes and checks of one form, timed. */
export interface ValidationTiming<V, S extends SyncFieldRecord> extends TimedWrites<V> {
  /**
   * Checks exactly the fields in `keys`, such as a wizard step's, or every
   * declared field for a submit. Each has then had its first check. Returns
   * true when they passed, whatever user errors there are.
   */
  validate(this: void, keys?: readonly (keyof S & string)[]): boolean;
}

/** What a timing needs of a form's state. */
export type TimedForm<V> = Pick<FormState<V>, "get" | "run" | "update" | "setValue" | "setTouched" | "reset" | "aside">;

/** Records the first check of `keys`, each with the mark of its latest check. Copies, so that a rollback has the old record. */
export function markChecked({ aside }: Pick<TimedForm<never>, "aside">, keys: readonly (string | CheckMark)[], mark?: CheckMark): void {
  const next = new Map(aside.current);
  for (const key of keys) next.set(key, mark);
  aside.current = next;
}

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

/**
 * Decides when `validateFields` runs for one form. The caller makes one per
 * form and calls it for edits, blurs and checks. The form's own `reset` and
 * `run` work as well as the ones here. It subscribes to nothing.
 *
 * It is for flat fields with synchronous checks, and ships no code for more.
 * It ignores conditions, schemas and the fields in rows, which a submit with
 * `validateFieldset` doesn't. Use `createFieldsetTiming` for those.
 *
 * A check that throws leaves an issue on its field, made by `mapError`.
 *
 * The form keeps which fields had their first check, so a second helper for the
 * same form goes on from there.
 *
 * ```ts
 * const affected = createEditSelector(fields);
 * const timing = createValidationTiming(form, fields, { affected });
 * timing.edit("password", "secret");
 * timing.blur("password");
 * if (timing.validate()) save(form.get().values);
 * ```
 */
export function createValidationTiming<V extends FieldInputs<S> & FieldReads<S[keyof S]>, S extends SyncFieldRecord>(
  form: TimedForm<V>,
  fields: S,
  { on, affected, mapError }: ValidationTimingOptions<NoInfer<V>, NoInfer<S>> = {},
): ValidationTiming<V, S> {
  type Key = keyof S & string;
  const check = (keys: readonly Key[]) => validateFields(form, fields, { keys, mapError });
  return {
    ...createTimedWrites<V, Key>(form, fields, { on, affected, check }),
    validate: (keys = Object.keys(fields)) =>
      form.run(() => {
        markChecked(form, keys);
        return check(keys);
      }),
  };
}
