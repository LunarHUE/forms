---
"@lunarhue/forms-solid": patch
---

Moving a row with `createRows` no longer marks a focused control as touched or runs blur validation when focus stays with it, even in browsers without `moveBefore`.
