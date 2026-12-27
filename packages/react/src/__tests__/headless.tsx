import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
// By path, because the package doesn't export asynchronous checks of single rows.
import { fieldRows, type FieldRowsOptions, type RowsForm } from "../../../core/src/define/field-rows.js";
import { mountFields, type MountFieldsOptions } from "../../../core/src/define/with-output.js";
import type { ArrayRows } from "../../../core/src/fields/array-rows.js";
import type { Fieldset } from "../../../core/src/fields/fieldset.js";
import { type AsyncChecks, createAsyncChecks } from "../../../core/src/validation/async.js";
import type { ResolveArgs, Row, RowList, StateHandle, SubmissionEngine } from "../index.js";

/** Runs every task, even after one throws, then throws the first error. */
function runAll(tasks: readonly (() => void)[]) {
  let thrown: { readonly error: unknown } | undefined;
  for (const task of tasks) {
    try {
      task();
    } catch (error) {
      thrown ??= { error };
    }
  }
  if (thrown) throw thrown.error;
}

/** Makes a form with `createAsyncChecks` for its rows. Both refuse work while disconnected. */
function createCheckedRows<F extends Fieldset, Props, Result>(
  { onStale, engine, ...rest }: Omit<MountFieldsOptions<F, Props, Result>, "rows"> & FieldRowsOptions,
  props: ResolveArgs<Props>,
) {
  let connected = true;
  let cancel: (() => void) | undefined;
  const gated: SubmissionEngine = (hooks) => {
    const inner = engine(hooks);
    cancel = () => inner.cancel();
    return {
      submit: (intent) => (connected ? inner.submit(intent) : Promise.resolve({ status: "cancelled", intent })),
      cancel,
    };
  };
  const inner = createAsyncChecks<Row>();
  const checks: AsyncChecks<Row> = {
    ...inner,
    run: (row, check, apply) => (connected ? inner.run(row, check, apply) : Promise.resolve({ status: "cancelled" })),
  };
  const rows = fieldRows({
    onStale(row) {
      checks.cancel(row);
      onStale?.(row);
    },
  });
  const { form }: RowsForm<F, Result> = mountFields({ ...rest, engine: gated, rows }, ...props);
  return {
    mounted: { form, checks },
    connect(this: void) {
      connected = true;
    },
    disconnect(this: void) {
      // Set first, because cancelling calls listeners and one of them may start other work.
      connected = false;
      runAll([inner.cancelAll, () => cancel?.()]);
    },
  };
}

/**
 * A form with asynchronous checks of its rows. A check is cancelled when its
 * row is removed or edited, before `onStale` is called, and when React
 * disconnects the component. It connects and disconnects as `useForm` does.
 */
export function useCheckedRows<F extends Fieldset, Props, Result>(
  options: Omit<MountFieldsOptions<F, Props, Result>, "rows"> & FieldRowsOptions,
  ...props: ResolveArgs<Props>
): { readonly form: RowsForm<F, Result>["form"]; readonly checks: AsyncChecks<Row> } {
  const [{ mounted, connect, disconnect }] = useState(() => createCheckedRows(options, props));
  useLayoutEffect(connect, [connect]);
  useEffect(() => disconnect, [disconnect]);
  return mounted;
}

/** Subscribes the component to an array's items and rows, given the handle and the rows of the same field. */
export function useRows<T>(handle: Pick<StateHandle<unknown>, "subscribe">, rows: ArrayRows<T>): RowList<T> {
  return useSyncExternalStore(handle.subscribe, rows.get, rows.get);
}
