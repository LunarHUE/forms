import type { Row } from "../fields/rows.js";
import { isPlainObject, own, sameEntries } from "../internal/equality.js";
import type { Path } from "../path.js";

/** One place where the current value differs from the incoming one. Don't change the values, the form shares them. */
export interface RebaseConflict {
  /** Object keys, and `Row.id` for an array item. It starts at the value the plan is for. */
  readonly path: Path;
  /** Undefined when the key is missing. The same goes for `baseline` and `incoming`. */
  readonly value: unknown;
  readonly baseline: unknown;
  readonly incoming: unknown;
  /** True when `value` differs from `baseline`, so taking `incoming` loses a change. */
  readonly dirty: boolean;
}

/** `"keep"` keeps the current value, `"take"` uses the incoming one, and `{ value }` uses that value unchecked. */
export type RebaseDecision = "keep" | "take" | { readonly value: unknown };

/** The rows of one array on each side, in item order, as in `RowList.rows`. */
export interface RebaseRows {
  readonly baseline: readonly Row[];
  readonly current: readonly Row[];
  readonly incoming: readonly Row[];
}

export interface RebaseInput<V> {
  readonly current: V;
  /** What `current` was last compared with. */
  readonly baseline: NoInfer<V>;
  /** The value from outside, such as a fresh server copy. It becomes the next baseline. */
  readonly incoming: NoInfer<V>;
  /** The form's dirty comparison, as in `createFormState`. */
  readonly equals: (a: unknown, b: unknown) => boolean;
  /**
   * The rows of the array at `path`. Its items are compared one by one when
   * all three sides have the same rows in the same order. Any other array,
   * also one without rows, is a single conflict, since an index alone doesn't
   * tell whether two items are the same row.
   */
  readonly rowsAt?: ((path: Path) => RebaseRows | undefined) | undefined;
}

export interface RebasePlan<V> {
  /** The next values. Shares what didn't change, and is `current` itself when nothing did. */
  readonly values: V;
  /** Where the plan uses the incoming or a resolved value, in the order `resolve` was asked. */
  readonly taken: readonly Path[];
  /** Where the current value stays although it differs from the incoming one. */
  readonly kept: readonly Path[];
}

/** A copy of an array or plain object. Spread keeps an own `__proto__` key a key. */
function copyOf(container: object): object {
  if (Array.isArray(container)) return [...container];
  const copy = { ...container };
  if (Object.getPrototypeOf(container) === null) Object.setPrototypeOf(copy, null);
  return copy;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null && isPlainObject(value);

/**
 * Plans how to move a form's baseline to `incoming` without losing edits. It
 * asks `resolve` once for each place where the current value differs from the
 * incoming one, whether or not the user changed it. Plain objects are compared
 * key by key, and arrays as `rowsAt` says.
 *
 * It changes nothing it is given and writes nothing, so a `resolve` that throws
 * leaves no trace. The caller commits `values` and `incoming`, as the baseline,
 * in one transaction, before anything else writes to the form.
 */
export function planRebase<V>(input: RebaseInput<V>, resolve: (conflict: RebaseConflict) => RebaseDecision): RebasePlan<V> {
  const { equals, rowsAt } = input;
  const taken: Path[] = [];
  const kept: Path[] = [];

  /** The next value at `path`. */
  const visit = (path: Path, value: unknown, baseline: unknown, incoming: unknown): unknown => {
    if (equals(value, incoming)) return value;

    /** Visits each child. A segment of the path names it, and a key finds it in its container. */
    const visitChildren = (container: object, before: object, next: object, children: Iterable<readonly [segment: string, key: string]>) => {
      let copy: object | undefined;
      for (const [segment, key] of children) {
        const child = own(container, key);
        const planned = visit([...path, segment], child, own(before, key), own(next, key));
        if (Object.is(planned, child)) continue;
        // Not an assignment, which would set the prototype for a key named `__proto__`.
        Object.defineProperty((copy ??= copyOf(container)), key, { value: planned, writable: true, enumerable: true, configurable: true });
      }
      return copy ?? container;
    };

    if (isObject(value) && isObject(incoming)) {
      const keys = Object.keys({ ...value, ...incoming });
      return visitChildren(value, isObject(baseline) ? baseline : {}, incoming, keys.map((key) => [key, key]));
    }
    if (Array.isArray(value) && Array.isArray(incoming) && Array.isArray(baseline)) {
      const rows = rowsAt?.(path);
      if (
        rows &&
        sameEntries(rows.current, rows.baseline) &&
        sameEntries(rows.current, rows.incoming) &&
        // Rows of another version of the array would pair the wrong items.
        [value, baseline, incoming].every((items) => items.length === rows.current.length)
      ) {
        return visitChildren(value, baseline, incoming, rows.current.map((row, index) => [row.id, String(index)]));
      }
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
