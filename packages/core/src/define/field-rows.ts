import { createArrayRows, type ArrayRows } from "../fields/array-rows.js";
import type { EachField } from "../fields/each.js";
import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import type { Row } from "../fields/rows.js";
import { own, sameEntries } from "../internal/equality.js";
import { listAt, type FormState } from "../internal/form-state.js";
import { setIssues } from "../internal/issues.js";
import type { MountedForm } from "./headless.js";
import type { FieldsetError } from "./with-output.js";

/** The names of the top-level `each` fields of `F`. */
export type EachKey<F> = { [K in keyof F & string]: F[K] extends EachField ? K : never }[keyof F & string];

/** Returns the rows of the `each` field at `key`, the same object on every call. */
export type FieldRows<F> = <K extends EachKey<F>>(key: K) => ArrayRows<F[K] extends EachField<infer T> ? FieldsetInput<T> : never>;

type Mounted<F extends Fieldset, Result, Intent, Call extends readonly unknown[]> = MountedForm<FieldsetInput<F>, Result, FieldsetError, Intent, Call>;

/** What `mountFields` returns for a form with rows. Its `dispose` lets go of the rows too. */
export interface RowsForm<F extends Fieldset, Result, Intent = undefined, Call extends readonly unknown[] = []>
  extends Omit<Mounted<F, Result, Intent, Call>, "form"> {
  readonly form: Mounted<F, Result, Intent, Call>["form"] & { readonly rows: FieldRows<F> };
}

/** Connects the rows of one form, for `mountFields`. */
export interface FieldRowsConnection<F extends Fieldset> {
  /**
   * Throws when two rows of a starting value have the same key. `wrapRest`
   * wraps the result once more, and what the rows write goes through it too.
   * `onMove` gets each error that is replaced by a copy with its new path.
   */
  readonly wrapState: (
    state: FormState<FieldsetInput<F>>,
    wrapRest?: (state: FormState<FieldsetInput<F>>) => FormState<FieldsetInput<F>>,
    onMove?: (from: object, to: object) => void,
  ) => FormState<FieldsetInput<F>>;
  readonly extend: <Result, Intent, Call extends readonly unknown[]>(mounted: Mounted<F, Result, Intent, Call>) => RowsForm<F, Result, Intent, Call>;
}

/** Makes the connection of each new form. `fieldRows` returns one. */
export type FieldRowsSource = <F extends Fieldset>(fields: F) => FieldRowsConnection<F>;

export interface FieldRowsOptions {
  /**
   * Called as in `createArrayRows`, for the rows of every `each` field of every
   * form mounted with this. Pass the `cancel` of a `createAsyncChecks<Row>()`.
   */
  readonly onStale?: ((row: Row) => void) | undefined;
}

/** What is known about any row of any `each` field. */
type AnyRow = FieldsetInput<Fieldset>;
type RowsState = FormState<Record<string, AnyRow[]>, FieldsetError>;

const isEachField = (node: object): node is EachField => own(node, "~each") === true;

/** How a `run` got to a list of rows, so that going back to the committed rows puts back their issues. */
interface Departure {
  /** The rows of the last commit. */
  readonly from: readonly Row[];
  /** The issues when the rows first changed. Undefined once something else changed the issues after that. */
  readonly issues: readonly FieldsetError[] | undefined;
  /** The issues left after the latest change of rows. Other issues mean that something else changed them. */
  readonly left: readonly FieldsetError[];
}

// The records hold only the lists of a form from `mountFields`.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const errorsAt = (record: object, key: string) => listAt(record, key) as readonly FieldsetError[];

/** Moves the errors at `key` that name a row by its index to where the row is now, and drops those of removed rows. */
function followRows(
  form: RowsState,
  key: string,
  before: readonly Row[],
  after: readonly Row[],
  onMove?: (from: object, to: object) => void,
): void {
  const indexes = new Map(after.map((row, index) => [row, index]));
  const follow = (errors: readonly FieldsetError[]) =>
    errors.flatMap((error): readonly FieldsetError[] => {
      const { path = [] } = error;
      const [name, from, ...rest] = path;
      if (name !== key || typeof from !== "number") return [error];
      const row = before[from];
      const to = row && indexes.get(row);
      if (to === undefined) return [];
      if (to === from) return [error];
      const moved = { ...error, path: [key, to, ...rest] };
      onMove?.(error, moved);
      return [moved];
    });
  const { errors, issues } = form.get();
  const found = errorsAt(issues, key);
  setIssues(form, key, follow(found));
  form.setErrors(key, follow(errorsAt(errors, key).slice(found.length)));
}

/**
 * Makes the `rows` option of `mountFields`. The form then has `rows`, which
 * returns the `createArrayRows` of a top-level `each` field, matched by the
 * field's `keyOf`. Without one, a replaced array keeps its rows by index.
 *
 * Two rows with the same key make the mount throw. Later they refuse the write
 * or reset that has them, whoever makes it, before anything changes.
 *
 * An error whose `path` goes through a row's index moves with the row, in the
 * same commit, and goes away with it. The array's own errors stay. An edit of a
 * row keeps its issues until the next validation, as for any field. A `run`
 * that removes rows and then sets the array it started with keeps the issues
 * too, unless they were changed in between. User errors stay cleared.
 *
 * An `each` inside a group or inside another row isn't tracked here. The
 * submission validator follows those nested keys separately.
 *
 * ```ts
 * const members = each(member, { keyOf: (row) => row.id });
 * const team = define({ fields: { members }, onSubmit: (values) => save(values) });
 * const { form, dispose } = mountFields({ definition: team, engine: createSubmissionEngine, rows: fieldRows() });
 * const rows = form.rows("members");
 * const [first] = rows.get().rows;
 * if (first) rows.move(first, 1);
 * ```
 */
export function fieldRows({ onStale }: FieldRowsOptions = {}): FieldRowsSource {
  return <F extends Fieldset>(fields: F): FieldRowsConnection<F> => {
    const arrays = new Map<string, ArrayRows<AnyRow>>();
    let unsubscribe: (() => void) | undefined;
    return {
      wrapState(given, wrapRest = (state) => state, onMove) {
        // Every key used below is an `each` field's, whose value is an array.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const state = given as unknown as RowsState;
        // By the rows a `run` got to. A nested `run` that throws goes back to
        // earlier rows, and so to their entry. The committed rows have none.
        let departures = new WeakMap<readonly Row[], Departure>();
        // Before `createArrayRows` subscribes, since `onStale` may write to the form.
        unsubscribe = state.subscribe(() => { departures = new WeakMap<readonly Row[], Departure>(); });
        const following: RowsState = {
          ...state,
          setValue(key, value, options) {
            const rows = arrays.get(key);
            if (!rows) {
              state.setValue(key, value, options);
              return;
            }
            // One transaction, so nobody sees the new rows with the old indexes.
            state.run(() => {
              const before = rows.get().rows;
              state.setValue(key, value, options);
              const after = rows.get().rows;
              if (after === before) return;
              const current = errorsAt(state.get().issues, key);
              const { from, issues, left } = departures.get(before) ?? { from: before, issues: current, left: current };
              const known = sameEntries(current, left) ? issues : undefined;
              followRows(state, key, before, after, onMove);
              if (after !== from) departures.set(after, { from, issues: known, left: errorsAt(state.get().issues, key) });
              else if (known) setIssues(state, key, known);
            });
          },
        };
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const result = wrapRest(following as unknown as typeof given);
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const wrapped = result as unknown as RowsState;
        for (const [key, node] of Object.entries(fields)) {
          if (isEachField(node)) arrays.set(key, createArrayRows(wrapped, key, { keyOf: node.keyOf, onStale }));
        }
        return result;
      },
      extend: ({ form, dispose }) => ({
        // `EachKey` allows only the names that `wrapState` put in the map.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        form: { ...form, rows: ((key: string) => arrays.get(key)) as FieldRows<F> },
        dispose() {
          try {
            dispose();
          } finally {
            unsubscribe?.();
            for (const rows of arrays.values()) rows.dispose();
          }
        },
      }),
    };
  };
}
