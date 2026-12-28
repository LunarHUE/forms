import { expectTypeOf, it } from "vitest";
import { each } from "../../fields/each.js";
import { field } from "../../fields/field.js";
import type { FieldsetInput } from "../../fields/fieldset.js";
import type { FormState } from "../../internal/form-state.js";
import { keepRowErrors, placeRowErrors, type PathError, type RowErrorPlacement, type SubmittedRowErrors } from "../place-rows.js";

const fields = { title: field(""), members: each({ id: field(""), email: field("") }, { keyOf: (row) => row.id }) };
type Values = FieldsetInput<typeof fields>;
interface ApiError extends PathError {
  readonly code: number;
}

declare const form: FormState<Values, ApiError>;
declare const state: FormState<Values>;
declare const texts: FormState<Values, string>;
declare const input: Values;
const error: ApiError = { message: "Taken", code: 409 };

it("takes top-level names and dotted names that start with one", () => {
  const placed = placeRowErrors(form, fields, input, { title: error, "members.0.email": [error] });
  expectTypeOf(placed).toEqualTypeOf<RowErrorPlacement<ApiError>>();
  placeRowErrors(form, fields, form.get().values, {});
  // @ts-expect-error The form has no such field.
  placeRowErrors(form, fields, input, { titel: error });
  // @ts-expect-error The form has no such array.
  placeRowErrors(form, fields, input, { "member.0.email": error });
  // @ts-expect-error The form's errors have a code.
  placeRowErrors(form, fields, input, { "members.0.email": { message: "Taken" } });
  // @ts-expect-error These fields aren't the form's.
  placeRowErrors(form, { other: field(1) }, input, {});
});

it("checks every segment of a name", () => {
  interface Machine {
    disks: { label: string; partitions: { mount: string; size?: number }[] }[];
    network: { hostname: string; proxy?: { host: string } | undefined };
    target: { kind: "path"; path: string } | { kind: "url"; url: string };
    created: Date;
    0: string;
  }
  type Names = Exclude<keyof SubmittedRowErrors<Machine>, keyof Machine>;
  expectTypeOf<Names>().toEqualTypeOf<
    | `disks.${number}`
    | `disks.${number}.label`
    | `disks.${number}.partitions`
    | `disks.${number}.partitions.${number}`
    | `disks.${number}.partitions.${number}.mount`
    | `disks.${number}.partitions.${number}.size`
    | "network.hostname"
    | "network.proxy"
    | "network.proxy.host"
    | "target.kind"
    | "target.path"
    | "target.url"
  >();
  const taken = { message: "Taken" };
  expectTypeOf({ "disks.0.partitions.0.mount": taken }).toExtend<SubmittedRowErrors<Machine>>();
  // @ts-expect-error The array is named "partitions".
  void ({ "disks.0.partition.0.mount": taken } satisfies SubmittedRowErrors<Machine>);
  // @ts-expect-error A date has no fields.
  void ({ "created.day": taken } satisfies SubmittedRowErrors<Machine>);
});

it("takes any name inside unknown and recursive values", () => {
  interface Folder {
    name: string;
    folders: Folder[];
  }
  const errors = { "extra.any.name": error, "root.name": error, "root.folders.0.folders.1.name": error };
  expectTypeOf(errors).toExtend<SubmittedRowErrors<{ extra: unknown; root: Folder }>>();
  // @ts-expect-error The first folder's own fields are still checked.
  void ({ "root.nam": error } satisfies SubmittedRowErrors<{ root: Folder }>);
});

it("takes the names of a server's own type when they fit", () => {
  type FromServer = Readonly<Partial<Record<"title" | `members.${number}.${string}`, ApiError>>>;
  expectTypeOf<FromServer>().toExtend<SubmittedRowErrors<Values, ApiError>>();
});

it("takes names that only the server knows", () => {
  expectTypeOf<Record<string, ApiError>>().toExtend<SubmittedRowErrors<Values, ApiError>>();
});

it("needs errors that can hold a path", () => {
  expectTypeOf<string>().not.toExtend<PathError>();
  // @ts-expect-error A string has no place for the path.
  placeRowErrors(texts, fields, input, {});
});

it("has the current path only for a changed field", () => {
  for (const entry of placeRowErrors(form, fields, input, {}).unapplied) {
    if (entry.reason === "changed") expectTypeOf(entry.path).toEqualTypeOf<readonly (string | number)[]>();
    else expectTypeOf(entry).not.toHaveProperty("path");
  }
});

it("gives keepRowErrors's state the type of the one it wraps", () => {
  const nested = new WeakSet();
  expectTypeOf(keepRowErrors(state, fields, nested)).toEqualTypeOf<FormState<Values>>();
  expectTypeOf(placeRowErrors(form, fields, input, {}, nested)).toEqualTypeOf<RowErrorPlacement<ApiError>>();
  // @ts-expect-error The errors have to be told apart by identity.
  keepRowErrors(state, fields, ["members.0.email"]);
});
