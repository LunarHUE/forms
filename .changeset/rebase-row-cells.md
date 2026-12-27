---
"@lunarhue/forms-core": patch
"@lunarhue/forms-react": patch
"@lunarhue/forms-solid": patch
---

`withRebase` and `withStoreRebase` merge edits to individual cells, including rows nested directly in other rows. With `keyOf`, a row added or removed on one side can merge independently. A reorder, ambiguous keys or competing insertions at the same position still resolve as a whole list.
