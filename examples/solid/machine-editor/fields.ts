import { each, field, type FieldsetInput, validate } from "@lunarhue/forms-solid";

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));
const positive = validate((value: string) => (Number(value) > 0 ? undefined : { message: "Enter a size above 0" }));

const partitions = each(
  { id: field(""), mount: field("", required), size: field("", positive) },
  { keyOf: ({ id }) => id },
);

const disks = each({ id: field(""), label: field("", required), partitions }, { keyOf: ({ id }) => id });

export const fields = { name: field("", required), region: field("", required), disks };

export type Machine = FieldsetInput<typeof fields>;
