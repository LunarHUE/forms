---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add `dirty` and `touched` to the fields of keyed rows in forms made with `withRows`, at any depth. `useFieldState` and `createFieldState` return both next to the value, and `rows.field(row, key).setTouched()` sets `touched`. `dirty` compares the field with the same row's in the baseline, so moving a row doesn't make its fields dirty, and any value but undefined is dirty in a row added since. Both follow the row when it moves, and `reset()` clears them.
