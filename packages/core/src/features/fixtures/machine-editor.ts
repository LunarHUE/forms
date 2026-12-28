import { withFeatures, withHistory, withRebase } from "../../define/feature-steps.js";
import { rebaseRows } from "../rebase-rows.js";
import { fieldTiming } from "../../define/field-timing.js";
import { pipe } from "../../define/pipe.js";
import { withAutosave } from "../../define/with-autosave.js";
import { withBaselineOnSubmit } from "../../define/with-baseline-on-submit.js";
import { withEngine } from "../../define/with-engine.js";
import { withFields } from "../../define/with-fields.js";
import { withRowErrors } from "../../define/with-row-errors.js";
import { withRows } from "../../define/with-rows.js";
import { withSubmission } from "../../define/with-submission.js";
import { withTimedValidation } from "../../define/with-validation.js";
import type { FormError } from "../../errors.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import { fieldset, type FieldsetInput, type FieldsetOutput } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import { mountDefinition } from "../../fixtures/mount.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import type { PlatformAbortSignal } from "../../value.js";

/** A size in GB, typed as text and saved as a number. */
const gigabytes: StandardSchemaV1<string, number> = {
  "~standard": {
    version: 1,
    vendor: "machine-editor",
    validate: (value) => {
      const size = Number(value);
      return size > 0 ? { value: size } : { issues: [{ message: "Enter a size" }] };
    },
  },
};
const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const fields = {
  name: field("", required),
  network: fieldset({ hostname: field("", required), address: field("") }),
  disks: each({ id: field(""), label: field("", required), size: schemaField(gigabytes, "") }, { keyOf: ({ id }) => id }),
};

/** A machine as the form holds it. */
export type Machine = FieldsetInput<typeof fields>;
export type Disk = Machine["disks"][number];

export interface SaveArguments {
  /** An autosave stores a draft. Only a save by the user publishes the machine. */
  readonly auto: boolean;
}

export type SaveErrors = Readonly<Partial<Record<"name" | `network.${string}` | `disks.${number}.${string}`, FormError>>>;

/** Resolves to the errors of a refused machine, or to nothing once it is stored. */
export type SaveMachine = (
  machine: FieldsetOutput<typeof fields>,
  options: SaveArguments & { readonly signal: PlatformAbortSignal },
) => Promise<SaveErrors | undefined>;

export interface MachineEditorProps {
  readonly machine: Machine;
  readonly save: SaveMachine;
}

export interface MachineEditorOptions {
  /** What dirty fields differ from: the last published machine, or whatever was saved last, drafts included. */
  readonly baseline?: "published" | "saved";
  readonly wait?: number;
}

const define = pipe(
  // Publishing replaces a draft save on its way.
  withEngine(latestWins(createSubmissionEngine)),
  withFields,
  withRows,
  withTimedValidation(fieldTiming()),
  withSubmission<SaveArguments>(),
  withRowErrors,
);

const machineForm = define(({ machine }: MachineEditorProps) => ({
  fields,
  defaultValues: machine,
  onSubmit: async (values, { props, input, intent, reject, signal }) => {
    const errors = await props.save(values, { ...intent, signal });
    if (errors) reject(errors);
    return input;
  },
}));

/**
 * An editor that autosaves drafts of a machine while its user edits and
 * publishes it on demand. A page calls `connect` when it shows the editor,
 * `disconnect` when it hides it, `receive` for each fresh server copy and `dispose` at the end.
 */
export function mountMachineEditor(props: MachineEditorProps, { baseline = "published", wait = 800 }: MachineEditorOptions = {}) {
  const editor = withFeatures(machineForm, withHistory(), withRebase(rebaseRows), withAutosave({ wait, args: { auto: true } }));
  // Both give a form of the same type, apart from a member that has no value.
  const { form, connect, disconnect, dispose } = baseline === "saved"
    ? mountDefinition(withFeatures(editor, withBaselineOnSubmit()), props)
    : mountDefinition(editor, props);
  if (baseline === "published") {
    form.status.subscribe(() => {
      const status = form.status.get();
      // Only the baseline moves. The form may already have newer edits.
      if (status.status === "succeeded") form.rebase(status.result, () => "keep");
    });
  }
  return {
    form,
    connect,
    disconnect,
    dispose,
    publish: () => form.submit({ auto: false }),
    /** Takes a machine that somebody else changed on the server, and keeps the user's unpublished edits. */
    receive(this: void, machine: Machine) {
      const result = form.rebase(machine, ({ dirty }) => (dirty ? "keep" : "take"));
      // The server has it already, so only what the user kept is left to save.
      form.autosave.markSaved(machine);
      return result;
    },
  };
}
