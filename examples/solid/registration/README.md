# Registration in Solid

A sign-up form that checks each field when you leave it, then again on every edit. Try the username `ada`, which is taken.

## Features

- `withTimedValidation(fieldTiming())` runs a field's first check on blur or submit.
- `debounce` and `validateAsync` ask whether a username is free 400 ms after the last edit. The length check runs first, so a short name sends no request.
- `createFieldPending` shows when the availability check is waiting or running.
- `validateWith` compares the confirmation with the password. Once the confirmation has been checked, editing either field checks it again.
- `withUI` puts a `TextField` on the form, which accepts only the names of text fields.

## Files

- [example.tsx](example.tsx) has the checks, the form definition and the page.
- [text-field.tsx](text-field.tsx) has the labelled input and its errors.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 25,722 B | 10,149 B | 9,232 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
