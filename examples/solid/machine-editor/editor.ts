import {
  define,
  pipe,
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
} from "@lunarhue/forms-solid";
import type { MachineApi } from "./api.js";
import { fields } from "./fields.js";
import { TextField } from "./text-field.js";

const defineForm = pipe(
  define,
  withFields,
  withRows,
  withValidation,
  withReject,
  withRowErrors,
  withUI({ fields: { TextField } }),
);

const editor = defineForm(({ initial, save }: MachineApi) => ({
  fields,
  defaultValues: initial,
  onSubmit: async (machine, { reject, signal }) => {
    const errors = await save(machine, signal);
    if (errors) reject(errors);
  },
}));

export const machineEditor = withFeatures(editor, withHistory(), withRebase(), withBaselineOnSubmit());
