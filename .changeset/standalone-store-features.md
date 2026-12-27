---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Add features to forms from the standalone `define` with steps from `./plugins`. `withFeatures(define({ ... }), withStore({ get, set, subscribe }), withHistory())` returns a definition for `useForm` and `createForm`. `withStore` keeps a form's values in step with a store your app owns, and `withStoreRebase` does so without losing unsaved edits. `withHistory` adds `form.history`, `withPersist` saves drafts and `withRebase` adds `form.rebase`. Each mounted form has its own features, which stop when its component unmounts. A store and a storage key can come from the form's props. The 0.2 plugins `bind`, `history`, `persist` and `rebase` keep their names and work as before.
