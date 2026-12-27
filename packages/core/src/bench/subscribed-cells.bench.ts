import { test } from "vitest";
import { define, each, field, pipe, withFields, withRows } from "../index.js";

const grid = pipe(define, withFields, withRows)((count: number) => ({
  fields: { items: each({ id: field(0), name: field(""), note: field("") }, { keyOf: (item) => item.id }) },
  defaultValues: { items: Array.from({ length: count }, (_, id) => ({ id, name: "a", note: "" })) },
}));

// Include the snapshot reads an adapter makes when a subscribed cell changes.
for (const count of [100, 1000]) {
  test(`edit one cell with ${count} subscribed rows`, async ({ bench }) => {
    const instance = grid["~mount"](count);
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
