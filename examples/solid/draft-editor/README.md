# Draft editor, Solid 2

A post editor that saves drafts while you type and publishes on demand. Use it to review how one `onSubmit` handles autosaves and two submit buttons.

## Features

- `withPersist` keeps the text in `localStorage` and restores it after a reload. It takes the key from the form's props, so each post has its own draft.
- A successful publish removes that draft, unless you typed something newer in the meantime. `withPersist` writes when the page is idle, so `draftStorage` also catches a write of the published text that comes later.
- `withAutosave` submits a draft 800 ms after the last edit. A restored draft is saved too.
- `withSubmission` passes `{ action: "draft" | "publish" }` to `onSubmit` as `intent`. Autosave sends `draft`, and `createWebSubmit` gives each button its own action.
- `reject` puts an error on an empty title or body when you publish. Drafts can be incomplete.

Clear empties both fields. The next autosave stores the empty draft. `Example` takes a `postId`, and a keyed `Show` mounts a new form when that changes.

The server in `api.ts` is a stand-in that logs each save to the console. It keeps published posts in memory, so they are gone after a reload. If the page closes before a publish is confirmed, the draft stays in the browser and is saved as a draft next time.

## Files

- [example.tsx](example.tsx) mounts the form and its buttons.
- [editor.ts](editor.ts) defines the form.
- [draft-storage.ts](draft-storage.ts) stores the drafts and drops published ones.
- [save-status.tsx](save-status.tsx) shows the autosave and publish status.
- [text-field.tsx](text-field.tsx) renders a labelled input or textarea with its errors.
- [api.ts](api.ts) stands in for the server.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 28,084 B | 10,979 B | 9,971 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
