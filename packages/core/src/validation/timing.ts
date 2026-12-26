import type { WriteOptions } from "../handle.js";
import { hasOwn } from "../internal/equality.js";
import type { FormKey, FormState } from "../internal/form-state.js";
import type { FormResetOptions } from "../store.js";
import type { ValidateTiming } from "../validator.js";
import type { FieldInputs, FieldReads, FieldRecord } from "./check.js";
import type { EditSelector } from "./dependencies.js";
import { validateFields, type ValidateFieldsOptions } from "./run.js";

export interface ValidationTimingOptions<V, S extends FieldRecord> extends Pick<ValidateFieldsOptions<S>, "mapError"> {
  /** What first checks a field, as in 0.2. Defaults to `"blur"`. After that, every edit does. */
  readonly on?: ValidateTiming | undefined;
  /**
   * Picks what an edit checks again. Pass the result of `createEditSelector`
   * when a check reads other fields. Without it, an edit checks its own field.
   */
  readonly affected?: EditSelector<FormKey<V>, keyof S & string> | undefined;
}

/** The writes and checks of one form, timed. */
export interface ValidationTiming<V, S extends FieldRecord> {
  /**
   * Writes the value and checks it in one commit, along with the fields that
   * depend on it. Only fields that had their first check are checked. A user
   * edit is the first check with `on: "input"`. With `edited: false` it isn't.
   * Does nothing when the value is the same by `Object.is`.
   */
  edit<K extends FormKey<V>>(this: void, key: K, value: V[K], options?: WriteOptions): void;
  /** Marks the field touched. With `on: "blur"`, also gives it its first check. */
  blur(this: void, key: FormKey<V>): void;
  /**
   * Checks exactly the fields in `keys`, such as a wizard step's, or every
   * declared field for a submit. Each has then had its first check. Returns
   * true when they passed, whatever user errors there are.
   */
  validate(this: void, keys?: readonly (keyof S & string)[]): boolean;
  /**
   * Resets the form, and every field waits for its first check again. The
   * form's own `reset` doesn't do the second part.
   */
  reset(this: void, options?: FormResetOptions<V>): void;
  /**
   * The form's `run`, for several of these calls in one commit. When `fn`
   * throws, it also takes back which fields had their first check. The form's
   * own `run` can't do that.
   */
  run<T>(this: void, fn: () => T): T;
}

/**
 * Decides when `validateFields` runs for one form. The caller makes one per
 * form and calls it instead of the form's own writes. It subscribes to nothing.
 *
 * ```ts
 * const affected = createEditSelector(fields);
 * const timing = createValidationTiming(form, fields, { affected });
 * timing.edit("password", "secret");
 * timing.blur("password");
 * if (timing.validate()) save(form.get().values);
 * ```
 */
export function createValidationTiming<V extends FieldInputs<S> & FieldReads<S[keyof S]>, S extends FieldRecord>(
  form: Pick<FormState<V>, "get" | "run" | "update" | "setValue" | "setTouched" | "reset">,
  fields: S,
  { on = "blur", affected, mapError }: ValidationTimingOptions<NoInfer<V>, NoInfer<S>> = {},
): ValidationTiming<V, S> {
  type Key = keyof S & string;
  // The fields that had their first check. Replaced and never changed, so `run` can put it back.
  let checked: ReadonlySet<Key> = new Set();

  const run = <T>(fn: () => T): T =>
    form.run(() => {
      const before = checked;
      // Caught in here, because a listener that throws doesn't undo the commit.
      try {
        return fn();
      } catch (error) {
        checked = before;
        throw error;
      }
    });

  const isDeclared = (key: string): key is Key => hasOwn(fields, key);

  const validate = (keys: readonly Key[] = Object.keys(fields)): boolean =>
    run(() => {
      checked = new Set([...checked, ...keys]);
      return validateFields(form, fields, { keys, mapError });
    });

  return {
    run,
    validate,
    edit(key, value, options) {
      run(() => {
        const { values } = form.get();
        form.setValue(key, value, options);
        if (form.get().values === values) return;
        if (on === "input" && options?.edited !== false && isDeclared(key)) checked = new Set([...checked, key]);
        const names: readonly string[] = affected ? affected([key]) : [key];
        validateFields(form, fields, { keys: [...checked].filter((name) => names.includes(name)), mapError });
      });
    },
    blur(key) {
      run(() => {
        form.setTouched(key);
        if (on === "blur" && isDeclared(key) && !checked.has(key)) validate([key]);
      });
    },
    reset(options) {
      run(() => {
        checked = new Set();
        form.reset(options);
      });
    },
  };
}
