---
"@lunarhue/forms-core": minor
"@lunarhue/forms-react": minor
"@lunarhue/forms-solid": minor
---

Use `field("", mask(format))` with `withFields` to format text as the user types. React and Solid's `textProps` apply the mask automatically. Pass `{ input, blur }` to finish formatting on blur. The field stores the edited text. A separate schema can convert it for submission. Programmatic writes and resets bypass masking.
