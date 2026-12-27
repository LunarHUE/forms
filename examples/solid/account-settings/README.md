# Account settings in Solid

A settings page built from components that belong to the form. Use it to review how `withUI`, form context and narrow subscriptions fit together.

## Features

- `withUI` puts `TextField`, `CheckboxField` and `SaveBar` on the form. The compiler rejects a field name whose value doesn't fit the component.
- Sections call `useFormContext(accountSettings)` for a typed form, so no props pass through the page.
- `createSelection` limits the preview to changes of the display name, and the save bar to changes in whether the form has edits or errors.
- `withBaselineOnSubmit` makes the saved values the new baseline. "Discard changes" goes back to the last save.
- Fields are first checked on blur, then on each edit.

## Files

- [example.tsx](example.tsx) mounts the form and provides it to the sections.
- [form.ts](form.ts) defines the fields, checks and submission.
- [sections.tsx](sections.tsx) reads the form from context.
- [ui.tsx](ui.tsx) has the components that `withUI` binds.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 30,675 B | 11,902 B | 10,816 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
