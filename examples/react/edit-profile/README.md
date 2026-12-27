# Edit profile in React

A settings form that starts from a saved profile. You can save it more than once or discard your edits.

## Features

- The definition takes the profile as a prop and uses it for `defaultValues`.
- `useSelector` reads whether any field is dirty. Save and Discard are disabled until one is.
- Each field shows "Edited" while its value differs from the baseline. Typing the old value back clears it.
- `form.reset()` returns to the baseline and clears the errors.
- `withBaselineOnSubmit` makes the values you saved the new baseline, so a later reset returns to them and not to the first profile.

## Files

- [example.tsx](example.tsx) has the form definition, a simulated save and the page.
- [fields.tsx](fields.tsx) has the text field and the checkbox.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 24,873 B | 9,796 B | 8,910 B |

Production JavaScript for this entire example, excluding React and React DOM.
<!-- bundle:end -->
