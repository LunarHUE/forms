---
"@lunarhue/forms-core": patch
"@lunarhue/forms-react": patch
"@lunarhue/forms-solid": patch
---

Keep direct error and touched-state changes inside the adapter batch on timed forms. Avoid redundant row error updates and restore React development diagnostics in browser bundles without a process global. Solid skips the mount effect for submission-only definitions and accepts read-only field handles.

Exporting a `validateRows` rule no longer requires the consumer's declaration emitter to name the private `Fieldset` type.
