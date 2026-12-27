---
"@lunarhue/forms-react": patch
---

Fix `require("@lunarhue/forms-react")` in Node, which threw `Cannot find module '#lunarhue/react'`. The `./mini` entry had the same error. The `@lunarhue/react-legacy` condition now works in the CommonJS build too.
