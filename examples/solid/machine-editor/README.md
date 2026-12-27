# Machine editor, Solid 2

An editor for a machine with disks, and partitions inside each disk. Use it to review how rows, undo, server updates and server errors work on one form.

## Features

- `withRows` and `each` track disks and partitions by `id`. `createRows` reads both levels, and a partition list stays with its disk when the disk moves.
- `withHistory` undoes and redoes edits, moves and removals.
- `withRebase` loads a newer server copy. Values you edited stay, and the others are updated. If you added, removed or moved a disk, the whole disk list counts as one edit. New server values clear the undo steps.
- `withReject` and `withRowErrors` put a server error on the partition it names, even if that row moved during the save.
- `withBaselineOnSubmit` makes the saved machine the one that later edits are compared with. Undo still works after a save.

## Try it

1. Change the region, then choose Load server changes. Your region stays, and the system disk gets its new label.
2. Set a mount point to `/boot` and save. Move the partition before the save ends. The error appears on the partition in its new place.

## Files

- [example.tsx](example.tsx) mounts the form.
- [editor.ts](editor.ts) defines the form and its features.
- [fields.ts](fields.ts) declares the fields, nested rows and checks.
- [disk-list.tsx](disk-list.tsx) and [partition-list.tsx](partition-list.tsx) render the two levels of rows.
- [row-actions.tsx](row-actions.tsx) moves and removes a row.
- [toolbar.tsx](toolbar.tsx) has undo, redo and loading server changes.
- [save-button.tsx](save-button.tsx) saves and shows the outcome.
- [text-field.tsx](text-field.tsx) renders a labelled input with its errors.
- [api.ts](api.ts) stands in for the server.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 44,642 B | 17,073 B | 15,507 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
