# Machine editor, Solid 2

An editor for a machine with disks, and partitions inside each disk. Use it to review how rows, undo, server updates and server errors work on one form.

## Features

- `withRows` and `each` track disks and partitions by `id`. `createRows` reads both levels, and a partition list stays with its disk when the disk moves.
- `withHistory` undoes and redoes edits, moves and removals.
- `withRebase(rebaseRows)` loads a newer server copy. Values you edited stay, and the others are updated. Disks and partitions are matched by `id`. When the two orders can't be merged, the whole list counts as one edit. New server values clear the undo steps.
- If the server changed something you edited too, the page shows both versions. The form is disabled until you pick one for each, so a save can't overwrite the server's change unnoticed.
- Loading and saving never overlap. Each disables the other's button. A failed load leaves your edits alone, and you can try again.
- `withReject` and `withRowErrors` put a server error on the partition it names, even if that row moved during the save. `reject` returns the errors it couldn't place. The save button lists those, for a row you removed, a field you edited during the save, or a problem that belongs to no field.
- `withBaselineOnSubmit` makes the saved machine the one that later edits are compared with. Undo still works after a save.

## Try it

1. Change the region, then choose Load server changes. The system disk gets its new label, and the page asks which region to keep.
2. Reload the page, remove the system disk, then load server changes. The server relabelled that disk, so the page asks whether it stays removed.
3. Set a mount point to `/boot` and save. Move the partition before the save ends. The error appears on the partition in its new place. Remove the partition instead, and the error is listed under the save button.
4. Set a size to 9000 and save. The refusal is about the whole machine, so it is listed there too.

The check for conflicts runs only when you load. A save sends the whole machine, so a real server should also refuse one made from an old revision.

## Files

- [example.tsx](example.tsx) mounts the form.
- [editor.ts](editor.ts) defines the form and its features.
- [fields.ts](fields.ts) declares the fields, nested rows and checks.
- [disk-list.tsx](disk-list.tsx) and [partition-list.tsx](partition-list.tsx) render the two levels of rows.
- [row-actions.tsx](row-actions.tsx) moves and removes a row.
- [toolbar.tsx](toolbar.tsx) has undo, redo and loading server changes.
- [server-changes.ts](server-changes.ts) loads the server copy and holds the unsettled conflicts.
- [conflicts.ts](conflicts.ts) rebases the form and finds what both sides changed.
- [conflict-list.tsx](conflict-list.tsx) asks which side to keep.
- [save-button.tsx](save-button.tsx) saves, shows the outcome and lists errors that no field shows.
- [text-field.tsx](text-field.tsx) renders a labelled input with its errors.
- [api.ts](api.ts) stands in for the server.

## Bundle size

<!-- bundle:start -->
| Minified | Gzip | Brotli |
| ---: | ---: | ---: |
| 50,619 B | 19,287 B | 17,493 B |

Production JavaScript for this entire example, excluding Solid and its web runtime.
<!-- bundle:end -->
