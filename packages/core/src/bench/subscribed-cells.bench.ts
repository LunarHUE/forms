import { test } from "vitest";
import { define, each, field, pipe, validate, withFields, withReject, withRows, withValidation } from "../index.js";

const grid = pipe(define, withFields, withRows, withValidation, withReject)(({ count, invalid }: { count: number; invalid: boolean }) => ({
  fields: { items: each({ id: field(0), name: field(""), note: field("", validate((value: string) => value ? undefined : { message: "Required" })) }, { keyOf: (item) => item.id }) },
  defaultValues: { items: Array.from({ length: count }, (_, id) => ({ id, name: "a", note: invalid ? "" : "ok" })) },
}));

// Include the snapshot reads an adapter makes when a subscribed cell changes.
for (const [count, invalid] of [[100, false], [1000, false], [100, true], [1000, true]] as const) {
  test(`edit one cell with ${count} subscribed rows, errors=${invalid}`, async ({ bench }) => {
    const instance = grid["~mount"]({ count, invalid });
    if (invalid) await instance.form.submit();
    const items = instance.form.rows("items");
    const rows = items.get().rows;
    const last = rows[rows.length - 1];
    if (!last) throw new Error("Empty grid");
    const unsubscribe = rows.flatMap((row) => (["id", "name", "note"] as const).map((key) => {
      const cell = items.field(row, key);
      cell.get();
      return cell.subscribe(() => cell.get());
    }));
    const target = items.field(last, "name");
    try {
      await bench("keystroke", () => {
        target.setValue(target.get().value === "a" ? "b" : "a");
      }).run();
    } finally {
      for (const stop of unsubscribe) stop();
      instance.dispose();
    }
  });
}
