---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Take definitions from the standalone `define` in `useForm` and `createForm`. The argument after the definition is the form's props, required when its config callback requires them. The form has `field(name)`, `submit`, `reset`, `run` and `status`. In Solid `status` is an accessor. An unmount cancels the pending submission.
