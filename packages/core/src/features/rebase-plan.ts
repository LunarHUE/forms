import { isPlainObject, own } from "../internal/equality.js";
import type { Path } from "../path.js";

/** One place where the current value differs from the incoming one. Don't change the values, the form shares them. */
export interface RebaseConflict {
  /** Object keys, and `Row.id` for an array item, at any depth. It starts at the value the plan is for. */
  readonly path: Path;
  /** Undefined when the key or the row is missing. The same goes for `baseline` and `incoming`. */
  readonly value: unknown;
  readonly baseline: unknown;
  readonly incoming: unknown;
  /** True when `value` differs from `baseline`, so taking `incoming` loses a change. */
  readonly dirty: boolean;
}

/**
 * `"keep"` keeps the current value, `"take"` uses the incoming one, and `{ value }` uses that value unchecked.
 * For a whole row, undefined means that there is no such row. So taking one the server removed removes it.
 */
export type RebaseDecision = "keep" | "take" | { readonly value: unknown };

/** Returns the next value at `path`, asking about each place where `value` differs from `incoming`. */
export type VisitRebase = (path: Path, value: unknown, baseline: unknown, incoming: unknown) => unknown;

/** Merges an array item by item, with `visit` for each. Returns `value` itself when nothing changed, and undefined when the array is one conflict. */
export type MergeArray = (
  path: Path,
  value: readonly unknown[],
  baseline: readonly unknown[],
  incoming: readonly unknown[],
  visit: VisitRebase,
) => readonly unknown[] | undefined;

export interface RebaseInput<V> {
  readonly current: V;
  /** What `current` was last compared with. */
  readonly baseline: NoInfer<V>;
  /** The value from outside, such as a fresh server copy. It becomes the next baseline. */
  readonly incoming: NoInfer<V>;
  /** The form's dirty comparison, as in `createFormState`. */
  readonly equals: (a: unknown, b: unknown) => boolean;
  /**
   * Merges the arrays that all three sides have, as `mergeRows` does. Without
   * it each array is a single conflict, since an index alone doesn't tell
   * whether two items are the same row.
   */
  readonly mergeArray?: MergeArray | undefined;
}

export interface RebasePlan<V> {
  /** The next values. Shares what didn't change, and is `current` itself when nothing did. */
  readonly values: V;
  /** Where the plan uses the incoming or a resolved value, in the order `resolve` was asked. */
  readonly taken: readonly Path[];
  /** Where the current value stays although it differs from the incoming one. */
  readonly kept: readonly Path[];
}

/** A copy of a plain object. Spread keeps an own `__proto__` key a key. */
function copyOf(container: object): object {
  const copy = { ...container };
  if (Object.getPrototypeOf(container) === null) Object.setPrototypeOf(copy, null);
  return copy;
}

/**
 * Plans how to move a form's baseline to `incoming` without losing edits. It
 * asks `resolve` once for each place where the current value differs from the
 * incoming one, whether or not the user changed it. Plain objects are compared
 * key by key, and arrays as `mergeArray` says.
 *
 * It changes nothing it is given and writes nothing, so a `resolve` that throws
 * leaves no trace. The caller commits `values` and `incoming`, as the baseline,
 * in one transaction, before anything else writes to the form.
 */
export function planRebase<V>(input: RebaseInput<V>, resolve: (conflict: RebaseConflict) => RebaseDecision): RebasePlan<V> {
  const { equals, mergeArray } = input;
  const taken: Path[] = [];
  const kept: Path[] = [];

  const visit: VisitRebase = (path, value, baseline, incoming) => {
    if (equals(value, incoming)) return value;

    if (isPlainObject(value) && isPlainObject(incoming)) {
      const before = isPlainObject(baseline) ? baseline : {};
      let copy: object | undefined;
      for (const key of Object.keys({ ...value, ...incoming })) {
        const child = own(value, key);
        const planned = visit([...path, key], child, own(before, key), own(incoming, key));
        if (Object.is(planned, child)) continue;
        // Not an assignment, which would set the prototype for a key named `__proto__`.
        Object.defineProperty((copy ??= copyOf(value)), key, { value: planned, writable: true, enumerable: true, configurable: true });
      }
      return copy ?? value;
    }
    if (Array.isArray(value) && Array.isArray(incoming) && Array.isArray(baseline)) {
      const merged = mergeArray?.(path, value, baseline, incoming, visit);
      if (merged) return merged;
    }

    const decision = resolve({ path, value, baseline, incoming, dirty: !equals(value, baseline) });
    if (decision === "keep") {
      kept.push(path);
      return value;
    }
    taken.push(path);
    return decision === "take" ? incoming : decision.value;
  };

  // Built from `V`s alone, except for what `resolve` returns, which its type can't check.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const values = visit([], input.current, input.baseline, input.incoming) as V;
  return { values, taken, kept };
}
