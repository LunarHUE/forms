# Draft editor, Solid 2

A post editor that saves drafts while you type and publishes on demand. Use it to review how one `onSubmit` handles autosaves and two submit buttons.

## Features

- `withPersist` keeps the text in `localStorage` and restores it after a reload.
- `withAutosave` submits a draft 800 ms after the last edit. A restored draft is saved too.
- `withSubmission` passes `{ action: "draft" | "publish" }` to `onSubmit` as `intent`. Autosave sends `draft`, and `createWebSubmit` gives each button its own action.
- `reject` puts an error on an empty title or body when you publish. Drafts can be incomplete.

Clear resets both fields. The next autosave stores the empty draft. The server in `api.ts` is a stand-in that logs each save to the console.

## Files

- [example.tsx](example.tsx) mounts the form and its buttons.
- [editor.ts](editor.ts) defines the form.
- [save-status.tsx](save-status.tsx) shows the autosave and publish status.
- [text-field.tsx](text-field.tsx) renders a labelled input or textarea with its errors.
- [api.ts](api.ts) stands in for the server.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 26,551 B | 10,426 B | 9,454 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
