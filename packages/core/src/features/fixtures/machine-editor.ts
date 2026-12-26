import { defineForm } from "../../define/definition.js";
import { fieldRows } from "../../define/field-rows.js";
import { fieldTiming } from "../../define/field-timing.js";
import { withRowErrors } from "../../define/output-submission.js";
import { pipe } from "../../define/pipe.js";
import { withFields } from "../../define/with-fields.js";
import { mountFields, withOutput } from "../../define/with-output.js";
import { withSubmission } from "../../define/with-submission.js";
import type { FormError } from "../../errors.js";
import { each } from "../../fields/each.js";
import { field, validate } from "../../fields/field.js";
import type { FieldsetInput, FieldsetOutput } from "../../fields/fieldset.js";
import { schemaField } from "../../fields/schema.js";
import type { StandardSchemaV1 } from "../../standard-schema.js";
import { createSubmissionEngine } from "../../submission/engine.js";
import { latestWins } from "../../submission/latest-wins.js";
import { quietSaves } from "../../submission/quiet-saves.js";
import type { PlatformAbortSignal } from "../../value.js";
import { autosave } from "../autosave.js";
import { baselineOnSubmit } from "../baseline-on-submit.js";
import { connection } from "../connection.js";
import { history } from "../history.js";
import { journal } from "../journal.js";
import { rebase } from "../rebase.js";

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
  network: { hostname: field("", required), address: field("") },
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

const define = pipe(defineForm, withFields, withOutput, withSubmission<SaveArguments>(), withRowErrors);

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
 * publishes it on demand. A page calls `form.connection.connect()` when it
 * shows the editor, `receive` for each fresh server copy and `dispose` at the end.
 */
export function mountMachineEditor(props: MachineEditorProps, { baseline = "published", wait = 800 }: MachineEditorOptions = {}) {
  const { form, dispose } = mountFields(
    {
      definition: machineForm,
      // Publishing replaces a draft save on its way. It would otherwise join that one and publish nothing.
      engine: quietSaves(latestWins(createSubmissionEngine), ({ auto }: SaveArguments) => auto),
      rows: fieldRows(),
      timing: fieldTiming(),
      features: (plan, made, update) => {
        const editor = pipe(
          plan,
          journal(),
          connection(),
          history(made),
          rebase(made, update),
          autosave(made, () => made.submit({ auto: true }), wait),
        );
        const saved: typeof editor = baseline === "saved" ? pipe(editor, baselineOnSubmit(made, update)) : editor;
        return saved;
      },
    },
    props,
  );
  if (baseline === "published") {
    form.status.subscribe(() => {
      const status = form.status.get();
      // Only the baseline moves. The form may already have newer edits.
      if (status.status === "succeeded") form.rebase(status.result, () => "keep");
    });
  }
  return {
    form,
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
