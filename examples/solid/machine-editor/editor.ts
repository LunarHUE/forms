import {
  define,
  pipe,
  rebaseRows,
  withBaselineOnSubmit,
  withFeatures,
  withFields,
  withHistory,
  withRebase,
  withReject,
  withRowErrors,
  withRows,
  withUI,
  withValidation,
  type UnappliedRowErrors,
} from "@lunarhue/forms-solid";
import type { MachineApi } from "./api.js";
import { fields } from "./fields.js";
import { TextField } from "./text-field.js";

interface MachineProps extends MachineApi {
  /** Gets the errors of a refused save that no field shows. */
  readonly reportUnapplied: (this: void, errors: readonly UnappliedRowErrors[]) => void;
}

const defineForm = pipe(
  define,
  withFields,
  withRows,
  withValidation,
  withReject,
  withRowErrors,
  withUI({ fields: { TextField } }),
);

const editor = defineForm(({ initial, save, reportUnapplied }: MachineProps) => ({
  fields,
  defaultValues: initial,
  onSubmit: async (machine, { reject, signal }) => {
    const errors = await save(machine, signal);
    if (errors && !signal.aborted) reportUnapplied(reject(errors).unapplied);
  },
}));

export const machineEditor = withFeatures(editor, withHistory(), withRebase(rebaseRows), withBaselineOnSubmit());
