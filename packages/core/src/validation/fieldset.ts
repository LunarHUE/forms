import type { FormError } from "../errors.js";
import type { Field } from "../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { parseField, type SchemaField } from "../fields/schema.js";
import { own } from "../internal/equality.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { checkField } from "./check.js";

/** Where something went wrong, from the root of the fieldset. A schema may report symbols, which `Path` leaves out. */
export type FieldsetPath = readonly PropertyKey[];

/**
 * A value that a check or a schema refused. A schema issue's `path` ends with
 * the issue's own path as plain keys, and `issue` is as the schema made it.
 */
export type FieldsetIssue =
  | { readonly source: "returned"; readonly path: FieldsetPath; readonly error: FormError }
  | { readonly source: "schema"; readonly path: FieldsetPath; readonly issue: StandardSchemaV1.Issue };

/** A check or schema that threw or rejected, which doesn't say whether the value is valid. */
export interface FieldsetFailure {
  readonly path: FieldsetPath;
  /** The value as it was thrown, even when it is undefined. */
  readonly cause: unknown;
}

/**
 * How one validation of a fieldset ended. Only `valid` has an output. For
 * `failed`, `issues` has what the checks and schemas that did run found.
 */
export type FieldsetResult<Output> =
  | { readonly status: "valid"; readonly output: Output }
  | { readonly status: "invalid"; readonly issues: readonly FieldsetIssue[] }
  | { readonly status: "failed"; readonly failures: readonly FieldsetFailure[]; readonly issues: readonly FieldsetIssue[] }
  | { readonly status: "cancelled" };

export interface ValidateFieldsetOptions {
  /** Once it aborts, no other field starts and the result is `cancelled`. */
  readonly signal?: PlatformAbortSignal | undefined;
}

/** What one field has come to so far. */
interface Entry {
  output: unknown;
  refused: boolean;
  readonly issues: FieldsetIssue[];
  readonly failures: FieldsetFailure[];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isField = (node: Field<unknown> | Fieldset): node is Field<unknown> => own(node, "~field") === true;

/** Looks for the schema itself, since a step may add other metadata named `schema`. A schema can be a function. */
const isSchemaField = (field: Field<unknown>): field is SchemaField => {
  const schema = own(field, "schema");
  return (isObject(schema) || typeof schema === "function") && "~standard" in schema;
};

/**
 * Validates `values` against every field of a nested fieldset and makes the
 * output to submit. A field's checks and then its schema get the value as it
 * was edited. The schema runs once, even when a check refused the value.
 *
 * Fields start in the order they are declared, without waiting for the
 * asynchronous schemas before them. Issues and failures come in that order
 * too, whichever schema settles first. The result is a promise only when a
 * schema returned one, so check before awaiting it.
 *
 * The output has new objects for the fieldset and the ones nested in it. A
 * schema field holds its schema's output there, and any other field the very
 * value it was given. Values the fieldset doesn't declare are left out.
 *
 * It writes nothing, and what a check or schema throws is in the result.
 * Aborting doesn't interrupt a running schema, so the promise waits for it and
 * then says `cancelled`. An abort can still land just before the caller
 * resumes, so look at the signal again before writing the result to a form.
 *
 * ```ts
 * const order = { note: field(""), item: { count: schemaField(countSchema, "1") } };
 * const result = await validateFieldset(order, { note: "", item: { count: "2" } });
 * if (result.status === "valid") save(result.output); // { note: "", item: { count: 2 } }
 * ```
 */
export function validateFieldset<T extends Fieldset>(
  fieldset: T,
  values: FieldsetInput<T>,
  { signal }: ValidateFieldsetOptions = {},
): FieldsetResult<FieldsetOutput<T>> | Promise<FieldsetResult<FieldsetOutput<T>>> {
  const entries: Entry[] = [];
  const pending: Promise<void>[] = [];
  const aborted = () => signal?.aborted === true;

  const add = (output: unknown): Entry => {
    const entry: Entry = { output, refused: false, issues: [], failures: [] };
    entries.push(entry);
    return entry;
  };

  const start = (field: Field<unknown>, value: unknown, path: FieldsetPath): Entry => {
    const entry = add(value);
    for (const failure of checkField(field, value)) {
      if (failure.source === "thrown") entry.failures.push({ path, cause: failure.cause });
      else entry.issues.push({ source: "returned", path, error: failure.error });
    }
    // A check may have aborted.
    if (!isSchemaField(field) || aborted()) return entry;

    const accept = (result: StandardSchemaV1.Result<unknown>) => {
      if (!result.issues) {
        entry.output = result.value;
        return;
      }
      // The schema refused the value even if its list is empty.
      entry.refused = true;
      for (const issue of result.issues) {
        const keys = (issue.path ?? []).map((segment) => (typeof segment === "object" ? segment.key : segment));
        entry.issues.push({ source: "schema", path: [...path, ...keys], issue });
      }
    };
    const fail = (cause: unknown) => { entry.failures.push({ path, cause }); };
    try {
      const result = parseField(field, value);
      // `instanceof` would miss another realm's promise and pass it on as an output of undefined.
      if ("then" in result) pending.push(Promise.resolve(result).then(accept).catch(fail));
      else accept(result);
    } catch (cause) {
      fail(cause);
    }
    return entry;
  };

  /** Starts the fields below `node` and returns what reads their output once all have settled. */
  const walk = (node: Fieldset, held: unknown, path: FieldsetPath): (() => unknown) => {
    if (!isObject(held)) {
      const name = path.length > 0 ? `"${path.map(String).join(".")}"` : "The fieldset";
      add(undefined).failures.push({ path, cause: new Error(`${name} needs an object of values.`) });
      return () => undefined;
    }
    const readers: (readonly [string, () => unknown])[] = [];
    for (const [key, child] of Object.entries(node)) {
      if (aborted()) break;
      const at = [...path, key];
      const value = own(held, key);
      if (isField(child)) {
        const entry = start(child, value, at);
        readers.push([key, () => entry.output]);
      } else {
        readers.push([key, walk(child, value, at)]);
      }
    }
    // `fromEntries` defines each key, so a field named `__proto__` can't change the prototype.
    return () => Object.fromEntries(readers.map(([key, read]) => [key, read()]));
  };

  const read = walk(fieldset, values, []);
  const finish = (): FieldsetResult<FieldsetOutput<T>> => {
    if (aborted()) return { status: "cancelled" };
    const issues = entries.flatMap((entry) => entry.issues);
    const failures = entries.flatMap((entry) => entry.failures);
    if (failures.length > 0) return { status: "failed", failures, issues };
    if (entries.some((entry) => entry.refused) || issues.length > 0) return { status: "invalid", issues };
    // `walk` followed the declared tree, and every schema returned its own output.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return { status: "valid", output: read() as FieldsetOutput<T> };
  };
  return pending.length > 0 ? Promise.all(pending).then(finish) : finish();
}
