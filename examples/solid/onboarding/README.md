# Onboarding in Solid

A three-step sign-up with team fields that depend on an earlier answer. One form holds every step, so going back keeps what was typed.

## Features

- `form.validate(keys)` checks only the current step's fields before moving on.
- `validateWhen` skips the team checks for personal use, and `submitWhen` leaves those keys out of the output. `teamName` and `teamSize` are optional in `onSubmit`.
- If the final submit finds an error, the form returns to the first step that needs a correction. Each field must have a step in `steps.ts`.
- The step itself is plain Solid state.
- Enter works on every step, and the heading takes focus when the step changes.

## Files

- [example.tsx](example.tsx) mounts the form with `createForm` and moves between steps.
- [form.ts](form.ts) defines the fields, conditions and submission.
- [steps.ts](steps.ts) lists the steps and the fields each one checks.
- [fields.tsx](fields.tsx) has the text and radio controls.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 28,669 B | 11,163 B | 10,177 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
