import { createEffect, flush } from "../__tests__/solid.js";
import { createRoot, createSignal, onCleanup } from "solid-js";
import { createFieldState, createForm, define, each, field, fieldTiming, pipe, type RowFieldHandle, type RowFieldState, validate, withFields, withRows, withTimedValidation } from "../index.js";

// The row benchmark from solid-form, with Solid signals built on the handles'
// `subscribe`: a form with `count` keyed rows and one error effect per row,
// as a list of row components would have. The `adapter` bridge reads each
// row through the adapter's `createFieldState` instead of the signal here.
const rows = each(
  {
    id: field(""),
    name: field("", validate((name: string) => (name === "" ? { message: "Required" } : undefined))),
    value: field(""),
  },
  { keyOf: ({ id }) => id },
);

// The old form ran its schema on every write, so this one validates on input.
const Form = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))((props: { readonly count: number }) => ({
  fields: { rows },
  defaultValues: { rows: Array.from({ length: props.count }, (_, i) => ({ id: `id-${i}`, name: `row-${i}`, value: "" })) },
}));

// The least an adapter needs: a signal holding the field's state, set from
// the handle's listener. The subscription ends with the owner.
function fieldSignal<T>(handle: RowFieldHandle<T>): () => RowFieldState<T> {
  const [state, setState] = createSignal(handle.get());
  onCleanup(handle.subscribe(() => setState(() => handle.get())));
  return state;
}

/** How a row reads its name field's error count: the hand-written signal, or the adapter's `createFieldState`. */
export type RowBridge = "signal" | "adapter";

export function rowsForm(count: number, bridge: RowBridge = "signal") {
  const read = bridge === "signal" ? fieldSignal<string> : createFieldState<string>;
  const form = createRoot((dispose) => {
    const list = createForm(Form, { count }).rows("rows");
    const runs = { errors: 0 };
    const names = list.get().rows.map((row) => list.field(row, "name"));
    for (const name of names) {
      const state = read(name);
      createEffect(() => state().errors.length, () => void runs.errors++);
    }
    const [first] = names;
    if (first === undefined) throw new Error("The benchmark needs at least one row.");
    return { first, runs, dispose };
  });
  // Solid 1 runs the effects once the root's function returns, so the count starts here.
  flush();
  form.runs.errors = 0;
  return form;
}

/** One keystroke on the first row's name, then the effects settle. */
export async function keystroke(form: ReturnType<typeof rowsForm>, text: string): Promise<void> {
  form.first.setValue(text);
  await Promise.resolve();
  flush();
}
