---
"@lunarhue/forms-react": patch
---

Fix `require("@lunarhue/forms-react")` in Node, which threw `Cannot find module '#lunarhue/react'`. The `@lunarhue/react-legacy` condition now works in the CommonJS build too.
