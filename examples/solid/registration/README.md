# Registration in Solid

A sign-up form that checks each field when you leave it, then again on every edit.

Try these usernames:

- `ada` and `grace` are taken. Leave the field to check the first name, then edit it to check again.
- `linus` looks available, but the server refuses it on submit.
- `offline` makes the lookup fail.
- Any other name of at least 3 characters works.

## Features

- `withTimedValidation(fieldTiming())` runs a field's first check on blur or submit.
- `debounce` and `validateAsync` ask whether a username is free 400 ms after the last edit. The length check runs first, so a short name sends no request.
- An edit aborts the previous lookup through its `signal`. A real check passes that `signal` to `fetch`.
- `createFieldPending` shows when the lookup is waiting or running. A finished lookup only says that a name looks available.
- An unavailable lookup shows a notice and lets the server check the name on submit. Try `ada` followed by `offline` to see the old error clear.
- `withReject` puts the server's refusal on the username, whatever the lookup said. Editing the username clears it.
- A status line under the button covers every outcome, including `invalid`.
- `validateWith` compares the confirmation with the password. Once the confirmation has been checked, editing either field checks it again.
- `withUI` puts a `TextField` on the form, which accepts only the names of text fields.

## Files

- [example.tsx](example.tsx) has the sample server, the checks, the form definition and the page.
- [text-field.tsx](text-field.tsx) has the labelled input and its errors.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 30,330 B | 11,822 B | 10,766 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
