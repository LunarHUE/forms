import type { FieldsetError } from "../define/with-output.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { sameAt, sameEntries, sameIssue } from "../internal/equality.js";
import { listAt, type CheckMark, type CheckPart } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import { createTransactionState } from "../internal/transaction.js";
import type { ValidateTiming } from "../validator.js";
import type { PlatformAbortSignal } from "../value.js";
import type { FieldRecord } from "./check.js";
import { createEditSelector } from "./dependencies.js";
import {
  validateFieldset,
  type CheckBatch,
  type CheckSiblings,
  type FieldsetFailure,
  type FieldsetPath,
  type FieldsetResult,
  type ScopedOutput,
} from "./fieldset.js";
import { toError } from "./fieldset-issues.js";
import { nextParts, partFinder } from "./part-checks.js";
import type { CheckWaits } from "./validate-async.js";
import { createTimedWrites, markChecked, partsOf, type TimedForm, type TimedWrites } from "./timing.js";

declare const AbortController: new () => { readonly signal: PlatformAbortSignal; abort(): void };

export interface FieldsetTimingOptions {
  /** What first checks a field. Defaults to `"blur"`. After that, every edit does. */
  readonly on?: ValidateTiming | undefined;
  /**
   * Gets what a check or schema threw after an edit or a blur, which return
   * nothing. `validate` returns it instead. Without this, it is dropped until
   * then. When it throws for a synchronous check, it undoes the edit or blur.
   */
  readonly onFailure?: ((failures: readonly FieldsetFailure[]) => void) | undefined;
}

/**
 * Whether a field's latest check is still running or waiting. It is true from
 * the edit, blur or `validate` that started the check until its issues are
 * written, so also during a delay from `debounce`. Every field in the
 * scope of one `validate` is pending until the whole scope has settled.
 * Synchronous checks never make it true. Nor does a submit, which has the form's `status`.
 */
export interface FieldPending {
  /** Inside `run` this includes the checks started so far. */
  get(this: void): boolean;
  /**
   * Calls `listener` when this field's value isn't what the listener last saw,
   * or what it was on subscribing, after the outermost `run` and the form's
   * own listeners. A newer check that replaces a pending
   * one changes nothing. Returns the function that unsubscribes.
   */
  subscribe(this: void, listener: () => void): () => void;
}

/** The writes and checks of one form whose fields are a fieldset, timed. A nested group or an array is one field here. */
export interface FieldsetTiming<T extends Fieldset> extends Omit<TimedWrites<FieldsetInput<T>>, "blur"> {
  /**
   * Marks the field touched. With `on: "blur"`, also gives it its first check. With `part`, a field inside
   * it, only that one gets its first check, and it isn't marked touched here. Until a blur without `part`,
   * a `validate` or a submit, the field's checks then run and show issues only for such parts.
   *
   * A `part` that `waits` is a row about to be added, and nothing is blurred. Its fields then wait for
   * their own first checks. A blur of one gives it that under every `on`. So does an edit of one, which
   * calls this first with `edited`, unless `on` is `"blur"`. A `validate` or a submit ends the waiting.
   */
  blur(this: void, key: keyof T & string, part?: CheckPart, edited?: boolean): void;
  /**
   * The form's own `update`, for several values in one write. It then checks
   * each field once that `edit` with `edited: false` would check for any of
   * them. So a check that reads other fields sees all of them written.
   */
  update(this: void, change: Parameters<TimedForm<FieldsetInput<T>>["update"]>[0]): void;
  /**
   * Validates every field, as a submit does, or exactly the top-level ones in
   * `keys`, such as a wizard step's. Each has then had its first check. Only a
   * `valid` result has an output, and only for the fields in scope.
   *
   * The result is a promise only when a schema returned one. It is then
   * `cancelled` if a field in scope, or one it depends on, was edited, checked
   * again or reset before it settled, or if the `run` around it threw.
   */
  validate(this: void): FieldsetResult<FieldsetOutput<T>> | Promise<FieldsetResult<FieldsetOutput<T>>>;
  validate<const Keys extends readonly (keyof T & string)[]>(
    this: void,
    keys: Keys,
  ): FieldsetResult<ScopedOutput<T, Keys>> | Promise<FieldsetResult<ScopedOutput<T, Keys>>>;
  /** Tells whether a top-level field has a pending check. It isn't part of the form's state, whose listeners it never calls. */
  pending(this: void, key: keyof T & string): FieldPending;
  /**
   * Aborts what is pending, at once even inside a `run`, and a `run` that
   * throws doesn't bring it back. Those checks write nothing and report no
   * failure, and their `validate` returns `cancelled`. Issues and first checks
   * stay, and later edits, blurs and `validate` check as before.
   */
  cancel(this: void): void;
  /**
   * `cancel` for good. From then on no check writes issues or reports a
   * failure, no field is pending, and `validate` returns `cancelled`.
   */
  dispose(this: void): void;
}

/**
 * Checks fields with conditions, schemas, nested groups or rows. Each check
 * is a `validateFieldset` of the top-level fields in
 * scope, so a field gets the issues that a submit of the same values gives it.
 * An edit also checks the fields whose checks or conditions read the edited one.
 *
 * Synchronous issues are in the same commit as the edit, blur or `validate`.
 * For an asynchronous schema, the field keeps the issues it had until the
 * schema settles, and only its latest check writes. Fields that depend on an
 * edited one are checked one by one, so a slow schema holds up its own field
 * alone. A `validate` writes once everything in its scope has settled.
 *
 * A late result never writes to a field that was reset or checked again. If
 * the form was written without `edit`, a result about the old value clears
 * the field's issues. A `run` that throws brings back the check it superseded.
 *
 * **Aborting.** The checks from `validateAsync` in one top-level field share a
 * signal. It aborts when a newer check of that field, a submit that wrote its
 * issues, a reset or `dispose` made their answer useless. The other fields of
 * the same `validate` go on. Inside a `run` it waits until the outermost one
 * ends, since a throw may still bring the check back. A submit that hasn't
 * written yet aborts nothing. The promise of `validate` waits for a check that
 * ignores its signal.
 *
 * **Delays.** Only an edit gives a check from `debounce` its delay. A
 * blur ends the delays that an edit of the same field started, once the
 * outermost `run` around it has ended. If a `run` throws and takes the blur
 * back, they go on. An abort ends them without checking.
 *
 * **Pending.** `pending(key)` follows a field's latest check, whatever made it
 * asynchronous. A `run` that throws brings back the check it superseded, and
 * the field is then still pending. So it is while a submit validates.
 *
 * **Thrown checks.** A check, condition or schema that throws or rejects says
 * nothing about the value, so it is not a field issue. As when a submit
 * fails, the fields in that check's
 * scope keep the issues they had, even if other checks found new ones. What a
 * superseded check threw, such as its `AbortError`, doesn't count.
 * `validate` returns `failed` with what was thrown. An edit is kept, and
 * `onFailure` gets it.
 *
 * ```ts
 * const steps = [["name", "address"], ["members"]] as const;
 * const timing = createFieldsetTiming(form, fields);
 * timing.edit("name", "Ada");
 * timing.blur("name");
 * const result = await timing.validate(steps[0]);
 * if (result.status === "valid") next(result.output.address);
 * ```
 */
export function createFieldsetTiming<T extends Fieldset>(
  form: TimedForm<FieldsetInput<NoInfer<T>>>,
  fieldset: T & CheckSiblings<T>,
  { on = "blur", onFailure }: FieldsetTimingOptions = {},
  // Internal, as in `checkOutput`.
  place: (error: FieldsetError, previous?: readonly FieldsetError[], used?: Set<FieldsetError>) => FieldsetError = (error) => error,
  validateValues = validateFieldset,
): FieldsetTiming<T> {
  type Key = keyof T & string;
  type Result = FieldsetResult<ScopedOutput<T, readonly Key[]>>;
  const { aside: checked, run } = form;
  // A group declares no dependencies, so it passes for a field without any. `CheckSiblings` checked the names.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const affected = createEditSelector<FieldRecord>(fieldset as unknown as FieldRecord);

  /**
   * The signals of each pending check that aren't aborted, by field, and the
   * delays of an edit's. Only for fields that asked for a signal.
   */
  const pending = new Map<CheckMark, { readonly controllers: Map<string, InstanceType<typeof AbortController>>; readonly waits: CheckWaits | undefined }>();
  /** The marks of all checks that haven't settled, superseded ones too. No rollback changes it, so what `cancel` removes stays cancelled. */
  const running = new Set<CheckMark | undefined>();
  /** Replaced whenever a field may have started or stopped being pending, so that each listener looks at its own. */
  const ticks = createTransactionState<object>(running);
  /** Whether a check was running when `ticks` last changed. */
  let wasRunning = false;
  let disposed = false;

  const isPending = (key: string): boolean => {
    const latest = checked.current?.get(key);
    // A submit's own mark isn't in `running`, but the check it found may be.
    return running.has(latest) || running.has(latest?.older);
  };

  /**
   * Calls the listeners of each field whose value changed. Only fields with a
   * listener cost anything. Without asynchronous checks it does nothing.
   */
  const showPending = () => {
    if (running.size === 0 && !wasRunning) return;
    wasRunning = running.size > 0;
    ticks.set({});
  };

  /** Whether `mark` is still the field's latest check, or the one a submit found and hasn't replaced yet. */
  const isLatest = (key: string, mark: CheckMark | undefined): boolean => {
    const latest = checked.current?.get(key);
    // A submit that hasn't written yet may still throw, so the check it found pending goes on.
    return checked.current?.has(key) === true && (latest === mark || latest?.older === mark);
  };

  /** Aborts what is obsolete and ends the delays that a blur asked to end. */
  const settlePending = () => {
    for (const [mark, { controllers, waits }] of pending) {
      for (const [key, controller] of controllers) {
        if (running.has(mark) && isLatest(key, mark)) continue;
        // First, since aborting calls listeners, which may write to the form.
        controllers.delete(key);
        controller.abort();
      }
      if (controllers.size === 0) pending.delete(mark);
      if (checked.current?.has(mark)) {
        const next = new Map(checked.current);
        next.delete(mark);
        checked.current = next;
        if (!waits) continue;
        // A step that the check hasn't reached yet doesn't wait either.
        waits.ended = true;
        for (const end of waits.ends) end();
      }
    }
  };
  const settledBefore = checked.settled;
  // Another timing of the same form has its own pending checks.
  checked.settled = () => {
    settledBefore?.();
    settlePending();
    // Last, since a listener may throw.
    showPending();
  };

  /** The fields whose value isn't the one in `old`. */
  const changedSince = (old: object): Key[] => {
    const values: object = form.get().values;
    return Object.keys(fieldset).filter((key) => !sameAt(values, old, key));
  };

  /** Validates `keys`, which have been marked as checked, and writes their issues. After an edit, a check may wait first. */
  const check = (keys: readonly Key[], edited?: boolean, batch?: CheckBatch): Result | Promise<Result> => {
    // The snapshot is only typed deeply readonly. Checks take the plain input.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const input = form.get().values as FieldsetInput<T>;
    const controllers = new Map<string, InstanceType<typeof AbortController>>();
    const waits: CheckWaits | undefined = edited ? { ended: false, ends: new Set() } : undefined;
    const signalFor = (key: string) => {
      const controller = controllers.get(key) ?? new AbortController();
      controllers.set(key, controller);
      return controller.signal;
    };
    // Only a check of one field finds parts, since `validate` gives all of its fields their whole first check.
    const parts = keys.flatMap((key) => partsOf(checked.current, key));
    const find = parts.length > 0 ? partFinder(parts) : () => true;
    const skip = (path: FieldsetPath) => find(path) === undefined;
    const result = validateValues<T, readonly Key[]>(fieldset, input, { keys, signalFor, waits, batch, parts, skip });
    const mark: CheckMark | undefined = result instanceof Promise ? {} : undefined;
    if (mark && !disposed) running.add(mark);
    if (mark && controllers.size > 0) pending.set(mark, { controllers, waits });
    // Supersedes the earlier checks. A synchronous one only copies the record if there may be any.
    if (mark || keys.some((key) => checked.current?.get(key))) markChecked(form, keys, mark);

    const finish = (all: Result): Result => {
      let settled = all;
      // A condition runs and may throw even for a field that `skip` leaves out.
      if (all.status === "failed") {
        const failures = all.failures.filter(({ path }) => !skip(path));
        settled = failures.length > 0 ? { ...all, failures } : { status: "invalid", issues: all.issues };
      }
      if (mark) pending.delete(mark);
      if (disposed || (mark && !running.delete(mark))) return { status: "cancelled" };
      return run(() => {
        const stale = affected(changedSince(input));
        const found = "issues" in settled ? settled.issues : [];
        const superseded: readonly PropertyKey[] = keys.filter((key) => !isLatest(key, mark));
        const failed = settled.status === "failed" && settled.failures.some(({ path: [key = ""] }) => !superseded.includes(key));
        const settledKeys: Key[] = [];
        let current = superseded.length === 0;
        for (const key of keys) {
          if (superseded.includes(key)) continue;
          const outdated = stale.includes(key);
          if (outdated) current = false;
          else if (failed) continue;
          else if (checked.current?.get(key) === mark) settledKeys.push(key);
          const issues = outdated ? [] : found.filter(({ path }) => path[0] === key && find(path));
          // Validation owns the issues list. Inherited keys such as constructor have none.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const previous = listAt(form.get().issues, key) as readonly FieldsetError[];
          const used = new Set<FieldsetError>();
          // Rechecking a sibling must not wake a cell whose issues stayed the same, so `place` may give the old one.
          const next = issues.map((issue) => place(toError(issue), previous, used));
          if (sameEntries(previous, next, sameIssue)) continue;
          setIssues<Record<string, unknown>>(form, key, next);
        }
        // Without its mark, a field says that nothing newer than its issues is on the way.
        if (mark && settledKeys.length > 0) markChecked(form, settledKeys);
        return current ? settled : { status: "cancelled" };
      });
    };
    return result instanceof Promise ? result.then(finish) : finish(result);
  };

  const cancel = () => {
    running.clear();
    settlePending();
    showPending();
  };

  const report = (result: Result) => {
    if (result.status === "failed") onFailure?.(result.failures);
  };

  /** Forgets the first checks of `keys` and of their parts, for one of the whole fields. */
  const forget = (keys: readonly Key[]) => {
    const next = new Map(checked.current);
    for (const key of keys) for (const entry of [key, ...partsOf(next, key)]) next.delete(entry);
    checked.current = next;
  };

  const validate = (keys: readonly Key[] = Object.keys(fieldset)) =>
    run(() => {
      forget(keys);
      markChecked(form, keys);
      return check(keys);
    });

  const checkEach = (keys: readonly Key[], edited?: boolean) => {
    const batch = {};
    for (const key of keys) {
      const result = check([key], edited, batch);
      if (result instanceof Promise) void result.then(report);
      else report(result);
    }
  };

  const writes = createTimedWrites<FieldsetInput<T>, Key>(form, fieldset, { on, affected, check: checkEach });

  return {
    ...writes,
    update(change) {
      run(() => {
        const { values } = form.get();
        form.update(change);
        checkEach(affected(changedSince(values)).filter((key) => checked.current?.has(key) === true), true);
      });
    },
    blur(key, part, edited) {
      run(() => {
        const parts = partsOf(checked.current, key);
        if (!part) {
          // Under another `on` a blur checks nothing, so the new rows go on waiting.
          if (parts.length > 0 && on === "blur") forget([key]);
          writes.blur(key);
        } else {
          const next = nextParts(part, parts, on, checked.current?.has(key) === true, edited);
          if (next) {
            forget([key]);
            markChecked(form, [key, ...next]);
          }
          // The write that follows checks, and only a blur ends delays.
          if (edited || part.waits) return;
          if (next) checkEach([key]);
        }
        const names = affected([key]);
        // An edit checks its fields one by one, so all the waits of a check are of the same field.
        const ended = [...pending].filter(([, { controllers, waits }]) => waits?.ended === false && names.some((name) => controllers.has(name)));
        if (ended.length > 0) markChecked(form, ended.map(([mark]) => mark));
      });
    },
    // The output has what is in `keys`, which the overloads say and `Partial` doesn't.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    validate: validate as FieldsetTiming<T>["validate"],
    pending: (key) => ({
      get: () => isPending(key),
      subscribe(listener) {
        let seen = isPending(key);
        return ticks.subscribe(() => {
          const now = isPending(key);
          if (now === seen) return;
          // First, since the listener may write.
          seen = now;
          listener();
        });
      },
    }),
    cancel,
    dispose() {
      disposed = true;
      cancel();
    },
  };
}
