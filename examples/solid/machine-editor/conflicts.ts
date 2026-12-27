import type { FormOf, RebaseConflict, Row } from "@lunarhue/forms-solid";
import type { Machine } from "./fields.js";
import type { machineEditor } from "./editor.js";

type MachineForm = FormOf<typeof machineEditor>;

/** A place that both the user and the server changed. */
export interface Conflict {
  readonly path: RebaseConflict["path"];
  readonly name: string;
  readonly mine: string;
  readonly theirs: string;
}

/** Shows a value of any depth on one line, without the ids. */
function describe(value: unknown): string {
  // A row that one side doesn't have.
  if (value === undefined) return "(removed)";
  if (Array.isArray(value)) return value.length > 0 ? `(${value.map(describe).join("; ")})` : "(none)";
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).filter(([key]) => key !== "id").map(([, part]) => describe(part)).join(" ");
  }
  // Every field of a machine is text.
  return typeof value === "string" && value ? value : "(empty)";
}

function numbered(kind: string, rows: readonly Row[], rowId: unknown): string {
  const index = rows.findIndex(({ id }) => id === rowId);
  return index < 0 ? `removed ${kind}` : `${kind} ${index + 1}`;
}

/** A path has row ids. The name has the numbers that the page shows. */
function nameOf(form: MachineForm, [key, diskId, field, partitionId, partitionField]: Conflict["path"]): string {
  if (diskId === undefined) return String(key);
  const disks = form.rows("disks");
  const { rows } = disks.get();
  const disk = rows.find(({ id }) => id === diskId);
  const inside = disk && partitionId !== undefined ? numbered("partition", disks.rows(disk, "partitions").get().rows, partitionId) : field;
  return [numbered("disk", rows, diskId), inside, partitionField].filter((part) => part !== undefined).join(" ");
}

/** Takes the server's news, keeps the user's edits and returns the places where the two clash. */
export function mergeMachine(form: MachineForm, machine: Machine): readonly Conflict[] {
  const found: RebaseConflict[] = [];
  form.rebase(machine, (place) => {
    if (!place.dirty) return "take";
    // Without a change on the server, a save overwrites nothing new.
    if (JSON.stringify(place.baseline) !== JSON.stringify(place.incoming)) found.push(place);
    return "keep";
  });
  return found.map(({ path, value, incoming }) => ({ path, name: nameOf(form, path), mine: describe(value), theirs: describe(incoming) }));
}

/** Settles one conflict and returns the others. */
export function settleConflict(
  form: MachineForm,
  machine: Machine,
  conflicts: readonly Conflict[],
  settled: Conflict,
  choice: "mine" | "theirs",
): readonly Conflict[] {
  if (choice === "theirs") {
    const target = settled.path.join("/");
    form.rebase(machine, ({ path }) => (path.join("/") === target ? "take" : "keep"));
  }
  // Taking a row can renumber those after it.
  return conflicts.filter((other) => other !== settled).map((other) => ({ ...other, name: nameOf(form, other.path) }));
}
