import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import type { NestedMembers } from "../fields/nested-handles.js";
import type { StateHandle } from "../internal/field-handle.js";
import type { CheckPart, FormKey, FormState } from "../internal/form-state.js";
import type { CheckSiblings, validateFieldset } from "../validation/fieldset.js";
import { createFieldsetTiming, type FieldPending, type FieldsetTiming, type FieldsetTimingOptions } from "../validation/fieldset-timing.js";
import { wrapRowWrites } from "../validation/row-writes.js";
import { markChecked, partsOf } from "../validation/timing.js";
import type { HeadlessForm } from "./headless.js";
import type { FieldsetError } from "./with-output.js";

/** The handle of a field in a form with timed checks. */
export interface TimedHandle<T> extends StateHandle<T, FieldsetError> {
  /** Marks the field touched. With `on: "blur"`, also gives it its first check. `setTouched` only sets the flag. */
  handleBlur(this: void): void;
  /** Whether a check of the field is on its way, such as for a spinner. Subscribe to it apart from the field. */
  readonly pending: FieldPending;
}

/** What the handle of a field in a fieldset or a row also has in a form with timed checks. */
export interface NestedBlur {
  /**
   * Marks this field touched. With `on: "blur"`, also gives it its first check, which leaves out
   * the fields beside it that had none. Does nothing when the row is gone.
   */
  readonly handleBlur: (this: void) => void;
}

/** `NestedBlur` when `Timed`, and nothing otherwise. */
export type BlurOf<Timed extends boolean> = Timed extends true ? NestedBlur : unknown;

/** The handles of a form with timed checks, by name. */
type TimedHandlesOf<F extends Fieldset> = { readonly [K in FormKey<FieldsetInput<F>>]: TimedHandle<FieldsetInput<F>[K]> & NestedMembers<F[K], FieldsetError, NestedBlur> };

/** Returns the handle of the field at `key` of a form with timed checks. For a union of keys it is one of their handles. */
export type TimedHandles<F extends Fieldset> = (<K extends keyof TimedHandlesOf<F>>(key: K) => TimedHandlesOf<F>[K]) & {
  /** Only a type, as in `FieldHandles`. */
  readonly "~handles"?: TimedHandlesOf<F>;
};

/** What a timing changes on a form. */
export interface TimedMembers<F extends Fieldset> extends Pick<FieldsetTiming<F>, "validate"> {
  /**
   * Returns the handle of a top-level field, the same one on every call. Its `setValue` also checks.
   * So does that of a handle inside a fieldset. Those have `handleBlur` too, but only top-level ones have `pending`.
   */
  readonly field: TimedHandles<F>;
}

type Form<F extends Fieldset, Result, Intent, Call extends readonly unknown[]> = HeadlessForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>;

/**
 * Called when a submit starts to validate. What it returns is called once,
 * when the submit's issues are written. It gives the fields to write them on:
 * those for which no newer check has settled.
 */
export type StartSubmit = () => () => readonly string[];

/** Connects the checks of one form, for `withTimedValidation`. */
export interface FieldTimingConnection<F extends Fieldset> {
  readonly wrapState: (state: FormState<FieldsetInput<F>>) => FormState<FieldsetInput<F>>;
  /** Only for a form whose state went through `wrapState`. */
  readonly startSubmit: StartSubmit;
  /**
   * With true it also aborts the pending checks and drops their results. Until it is called with false, writes and blurs
   * don't check and `validate` returns `cancelled`. First checks stay.
   */
  readonly pause: (paused: boolean) => void;
  /** Returns the form with the members of its timing. Only for a form whose state went through `wrapState`. */
  readonly extend: <Result, Intent, Call extends readonly unknown[]>(
    form: Form<F, Result, Intent, Call>,
  ) => Omit<Form<F, Result, Intent, Call>, keyof TimedMembers<F>> & TimedMembers<F>;
}

/**
 * Makes the connection of each new form, whose definition has checked what its fields read. `fieldTiming` returns one.
 * `place` can swap each error for a copy before it is written, and `validate` replaces `validateFieldset`, as in `checkOutput`.
 */
export type FieldTimingSource = <F extends Fieldset>(
  fields: F,
  place?: (error: FieldsetError) => FieldsetError,
  validate?: typeof validateFieldset,
) => FieldTimingConnection<F>;

/**
 * Makes the timing for `withTimedValidation`. The form then checks its fields
 * on edits and blurs, and each handle has `handleBlur`. `on` picks what first
 * checks a field.
 *
 * Every write to the form checks: `setValue` on a handle, what `rows` does,
 * and a feature's `update` that changes values. A submit is the first check of
 * all fields, so correcting a refused value clears its error in the same
 * commit. When the field has an asynchronous schema, the error stays until
 * that settles.
 *
 * The `handleBlur` of a field in a fieldset or a row touches and first checks
 * that field alone. The fields beside it show no issues, and their checks
 * don't run, until they are blurred too. A blur of the top-level field, a
 * `validate` or a submit checks all of it, and so does every edit from then
 * on. With `on: "input"`, an edit inside a fieldset or a row checks all of it.
 *
 * A row from `append` or `insert` shows no issues at first, even when its array
 * already had its first check. Its fields wait one by one for a blur, or for
 * an edit unless `on` is `"blur"`. The next `validate` or submit checks them all.
 * The array's own checks and the other rows go on as before.
 *
 * `form.validate(keys)` checks some top-level fields, such as a wizard
 * step's, and returns their output. It doesn't submit.
 *
 * A submit runs each check once itself. If a field is checked again while the
 * submit validates, the newer check decides its errors. Until that one
 * settles, the field shows the submit's errors that the edit didn't make stale.
 * A check that was pending when the submit started still writes until the
 * submit does, which aborts it. If the submit is cancelled or a check in it throws, it writes
 * nothing, and the pending check goes on.
 *
 * A handle's `pending` tells whether an asynchronous check of its field, delayed
 * or running, still has to write. It has its own subscription, so it wakes
 * neither the field's listeners nor other fields'. A submit's checks don't
 * count, since `form.status` has those.
 *
 * What a check throws goes to `onFailure` after an edit or blur, and into the
 * settlement after a submit. `onFailure` is shared by every form that uses
 * this timing. It may be called inside the edit's commit, so don't submit from it.
 *
 * Once the form is unmounted, pending checks are aborted, late results are dropped, writes no longer
 * check and `validate` returns `cancelled`.
 *
 * ```ts
 * const defineTimed = pipe(define, withFields, withRows, withTimedValidation(fieldTiming()));
 * const signup = defineTimed({ fields: { name: field("", validateAsync(free)), address } });
 * // In a component, with `const form = useForm(signup)`:
 * const name = form.field("name");
 * name.setValue("Ada");
 * name.handleBlur();
 * const stop = name.pending.subscribe(() => showSpinner(name.pending.get()));
 * const result = await form.validate(["name", "address"]);
 * if (result.status === "valid") next(result.output.address);
 * ```
 */
export function fieldTiming(options?: FieldsetTimingOptions): FieldTimingSource {
  return <F extends Fieldset>(fields: F, place?: (error: FieldsetError) => FieldsetError, validateValues?: typeof validateFieldset): FieldTimingConnection<F> => {
    type Values = FieldsetInput<F>;
    let state: FormState<Values>;
    let timing: FieldsetTiming<F>;
    /** True while paused. */
    let off = false;

    const validate = (keys: readonly (keyof F & string)[] = Object.keys(fields)) =>
      off ? { status: "cancelled" } : timing.validate(keys);

    return {
      wrapState(given) {
        state = given;
        // The validation steps put `CheckSiblings` on the fields of the definition.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        timing = createFieldsetTiming<F>(given, fields as F & CheckSiblings<F>, options, place, validateValues);
        return {
          ...given,
          setValue: (key, value, write) => { (off ? given.setValue : timing.edit)(key, value, write); },
          update: (change) => { (off ? given.update : timing.update)(change); },
        };
      },
      pause(paused) {
        off = paused;
        if (paused) timing.cancel();
      },
      startSubmit() {
        // A copy, since a listener may submit before the delays that its blur ends are over.
        const marks = new Map(state.aside.current);
        for (const key of Object.keys(fields)) {
          const latest = state.aside.current?.get(key);
          // The mark of a submit that wrote nothing is still there, over the check that it found.
          marks.set(key, { older: latest?.older ?? latest });
          for (const part of partsOf(marks, key)) marks.delete(part);
        }
        state.aside.current = marks;
        return () => {
          // A field without a mark had a newer check that settled, or a reset.
          const keys = Object.keys(fields).filter((key) => state.aside.current?.get(key));
          // A newer check that is still pending keeps its own mark, and writes last.
          markChecked(state, keys.filter((key) => state.aside.current?.get(key) === marks.get(key)));
          return keys;
        };
      },
      extend(form) {
        const handles = new Map<string, object>();
        const field = <K extends FormKey<Values>>(key: K) => {
          let handle = handles.get(key);
          if (!handle) {
            const handleBlur = () => { (off ? state.setTouched : timing.blur)(key); };
            // For the handles in the field, which touch themselves.
            const blurPart = (part: CheckPart, edited?: boolean) => { if (!off) timing.blur(key, part, edited); };
            const rows = wrapRowWrites(timing.run, blurPart);
            handles.set(key, (handle = { ...form.field(key), handleBlur, "~blur": blurPart, "~rows": rows, pending: timing.pending(key) }));
          }
          // The map has under each key the handle that was made for it.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          return handle as TimedHandle<Values[K]> & NestedMembers<F[K], FieldsetError, NestedBlur>;
        };
        return {
          ...form,
          field,
          // The overloads give the output of `keys`, which this passes on.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          validate: validate as FieldsetTiming<F>["validate"],
        };
      },
    };
  };
}
