# Edit profile in Solid

A settings form that starts from a saved profile. You can save it more than once or discard your edits.

## Features

- The definition takes the profile as a prop and uses it for `defaultValues`.
- `createSelection` reads whether any field is dirty. Save and Discard are disabled until one is.
- Each field shows "Edited" while its value differs from the baseline. Typing the old value back clears it.
- `form.reset()` returns to the baseline and clears the errors.
- `withBaselineOnSubmit` makes the values you saved the new baseline, so a later reset returns to them and not to the first profile.

## Loading another profile

Mount the editor once the profile is available. The form reads its initial props once. When switching users, remount the editor for the new profile ID. For a fresh copy of the same profile, `form.reset({ values: profile })` discards local edits. To keep edits during a refresh, see [the machine editor](../machine-editor/).

## Files

- [example.tsx](example.tsx) has the form definition, a simulated save and the page.
- [fields.tsx](fields.tsx) has the text field and the checkbox.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 25,025 B | 9,890 B | 8,955 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
