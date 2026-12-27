# Solid login

Signs a user in, with checks in the browser and errors from the server on the same fields.

## Features

- `withTimedValidation` first checks a field on blur or submit, then on every edit.
- `form.Field` and `textProps` bind each input and connect it to its error message.
- The submission status disables the button while the request runs and reports the outcome.
- `withReject` puts the server's refusal on the password field. Editing the password clears it.
- A request that throws settles as `failed`, and the user can submit again.

The sample server accepts `ada@example.com` with the password `correct horse`. It throws for `offline@example.com` and refuses everything else.

## Files

- [example.tsx](./example.tsx) has the form.
- [login.ts](./login.ts) defines the fields, checks and submission.
- [server.ts](./server.ts) stands in for the sign-in request.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 26,829 B | 10,563 B | 9,574 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
