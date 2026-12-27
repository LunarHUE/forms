# Team management in Solid

An editable member list. Rows keep their identity, so inputs, focus and errors stay with a member who moves.

## Features

- `each` declares the row's fields and `withRows` gives the form `append`, `remove` and `move`.
- `keyOf` matches rows by member id when the whole array is replaced.
- `validateRows` puts a duplicate email error on the row that repeats it. A separate array check requires an admin.
- The first submit checks the list. After that, every edit does.
- The move buttons keep focus at the ends of the list. Removing a member moves focus to "Add member".

## Files

- [example.tsx](example.tsx) mounts the form with `createForm` and renders the list.
- [form.ts](form.ts) defines the rows, checks and submission.
- [member.tsx](member.tsx) edits one row and subscribes to its fields.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 32,970 B | 12,958 B | 11,801 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
