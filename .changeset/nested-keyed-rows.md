---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Edit rows inside rows in forms made with `withRows`. When a row has an `each` field of its own, `form.rows("orders").rows(row, "lines")` returns its rows, typed and at any depth. They stay with `row` when it moves, and writing to them after `row` is removed does nothing. `EachRows<typeof orders>` is the type to give a component's props. Two rows with the same key inside one parent are refused as they are at the top level.
