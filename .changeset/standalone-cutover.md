---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Remove the 0.2 form factories, plugin host and mini and text entries. Import `define`, `pipe` and the optional steps directly from your package root. Use `useForm` in React or `createForm` in Solid to mount a definition. Solid 1 applications continue to use `@lunarhue/forms-solid/v1`.

The 0.3 release group includes core, React and Solid. The separate bind, schema and devtools packages stay on 0.2.
