import type { FormError } from "../errors.js";
import type { EachField } from "../fields/each.js";
import type { Field, FieldCondition, FieldError } from "../fields/field.js";
import type { Fieldset, FieldsetInput, FieldsetOutput } from "../fields/fieldset.js";
import { isSchema, issuePath, parseField, type SchemaField } from "../fields/schema.js";
import { own } from "../internal/equality.js";
import type { CheckPart } from "../internal/form-state.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { checkField, type CheckFailure, type FieldReads } from "./check.js";
import type { DependencyName, Unreadable } from "./dependencies.js";
import type { AsyncField, CheckWaits, StartedChecks } from "./validate-async.js";

/** Where something went wrong, from the root of the fieldset. A schema may report symbols, which `Path` leaves out. */
export type FieldsetPath = readonly PropertyKey[];

/**
 * A value that a check or a schema refused. A schema issue's `path` ends with
 * the issue's own path as plain keys, and `issue` is as the schema made it.
 * `from` is the path of the array whose `validateRows` put the error inside it.
 * `reads` has the top-level fields that a schema for the whole form was given.
 */
export type FieldsetIssue =
  | { readonly source: "returned"; readonly path: FieldsetPath; readonly error: FormError; readonly from?: FieldsetPath }
  | { readonly source: "schema"; readonly path: FieldsetPath; readonly issue: StandardSchemaV1.Issue; readonly reads?: readonly string[] };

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

/** What the checks after one edit share, which run field by field. A schema for the whole form keeps its answer here. */
export interface CheckBatch {
  input?: unknown;
  answer?: unknown;
}

export interface ValidateFieldsetOptions {
  /** Once it aborts, no other field starts and the result is `cancelled`. Checks from `validateAsync` get it. */
  readonly signal?: PlatformAbortSignal | undefined;
  /** Never set here. `ValidateScopeOptions` has the scope, whose output is another type. */
  readonly keys?: undefined;
  readonly signalFor?: undefined;
  readonly waits?: undefined;
  readonly batch?: undefined;
  readonly parts?: undefined;
  readonly skip?: undefined;
}

export interface ValidateScopeOptions<Keys extends readonly string[]> extends Pick<ValidateFieldsetOptions, "signal"> {
  /** The top-level fields and groups to validate, in any order. None for an empty list. */
  readonly keys: Keys;
  /**
   * Gives the checks in one top-level field, its rows included, a signal of
   * their own instead of `signal`. Called for a field that has a check from
   * `validateAsync`, or checks that wait for its schema. Aborting it stops
   * nothing else.
   */
  readonly signalFor?: ((key: string) => PlatformAbortSignal) | undefined;
  /** Lets the checks from `debounce` wait, which add here what ends their wait. Without it they run at once. */
  readonly waits?: CheckWaits | undefined;
  /** Not read here, since each field has its own checks and schema. */
  readonly batch?: CheckBatch | undefined;
  /** Not read here. The only parts of the field in `keys` whose checks `skip` lets run. */
  readonly parts?: readonly CheckPart[] | undefined;
  /** Tells whether something else already refused the field at `path`, or doesn't ask about it, so that its schema and checks don't run. */
  readonly skip?: ((path: FieldsetPath) => boolean) | undefined;
}

/** `K`, or never when it is a union, which doesn't say which of its names is there. */
type Single<K> = [K] extends [(K extends unknown ? (name: K) => void : never) extends (name: infer Every) => void ? Every : never] ? K : never;

/** The names that are in `Keys` for certain. None for a list of unknown length. */
type Certain<Keys extends readonly string[]> = number extends Keys["length"]
  ? never
  : { [I in keyof Keys]: Single<Keys[I]> }[number];

type Flat<T> = { [K in keyof T]: T[K] };

/**
 * The part of a fieldset's output that validating only `Keys` makes. A name
 * that `Keys` may not have, as in a `("a" | "b")[]`, has an optional key.
 * Each member of a union of tuples, such as a wizard's steps, has its own output.
 */
export type ScopedOutput<T, Keys extends readonly string[]> = Keys extends unknown
  ? Flat<
      Pick<FieldsetOutput<T>, Certain<Keys> & keyof FieldsetOutput<T>> &
        Partial<Pick<FieldsetOutput<T>, Exclude<Keys[number], Certain<Keys>> & keyof FieldsetOutput<T>>>
    >
  : never;

/** `unknown` when the group that `F` is in has everything its checks read. */
type CheckReads<F, Group> = unknown extends FieldReads<F>
  ? unknown
  : [Unreadable<FieldReads<F>, FieldsetInput<Group>>] extends [never]
    ? unknown
    : FieldError<`This check reads "${Unreadable<FieldReads<F>, FieldsetInput<Group>>}", which isn't beside its field or has another type.`>;

/** The names `F` depends on that aren't beside it. */
type MissingName<F, Group> = Exclude<DependencyName<F>, `${keyof Group & (string | number)}`>;

/** `CheckReads`, once every name is known to be in the group. A name typed as `string` could be any of them, so it passes. */
type CheckField<F, Group> = {} extends Record<MissingName<F, Group>, true>
  ? CheckReads<F, Group>
  : FieldError<`There is no field "${MissingName<F, Group>}" beside this one to depend on.`>;

/**
 * Changes nothing in an intersection with `T` when every field in `T`, rows
 * included, finds what it depends on and what its checks read beside it. A
 * fieldset without known names passes, which also ends the recursion for the
 * plain `Fieldset` type. A generic caller has to put this on its own
 * parameter.
 */
export type CheckSiblings<T> = string extends keyof T
  ? unknown
  : {
      readonly [K in keyof T]: T[K] extends Field<unknown>
        ? CheckField<T[K], T> & (T[K] extends EachField<infer Row> ? { readonly row: CheckSiblings<Row> } : unknown)
        : CheckSiblings<T[K]>;
    };

/** What one field has come to so far. */
interface Entry {
  output: unknown;
  refused: boolean;
  readonly issues: FieldsetIssue[];
  readonly failures: FieldsetFailure[];
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isField = (node: Field<unknown> | Fieldset): node is Field<unknown> => own(node, "~field") === true;
const isEachField = (field: Field<unknown>): field is EachField => own(field, "~each") === true;
const isAsyncField = (field: Field<unknown>): field is Field<unknown> & AsyncField => own(field, "~async") !== undefined;

/** Looks for the schema itself, since a step may add other metadata named `schema`. */
const isSchemaField = (field: Field<unknown>): field is SchemaField => isSchema(own(field, "schema"));

const holds = (conditions: readonly FieldCondition[] = [], value: unknown, siblings: object): boolean =>
  // Each condition takes the field's input and its siblings, which `FieldCondition` can't say.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  conditions.every((test) => (test as (value: unknown, values: object) => boolean)(value, siblings));

/**
 * Validates `values` against every field of a nested fieldset and makes the
 * output to submit. A field's schema and then its checks get the value as it
 * was edited, in the order they are declared. They stop at the first one that
 * refuses the value or throws, so a field has the issues of one step, all of
 * them. This never stops another field.
 *
 * A check from `validateWith` reads the fields beside its own: the ones in the
 * same nested group, or in the same row. It gets that group or row itself, as
 * it was edited, so no schema's output is in it.
 *
 * An `each` field's own checks run once on the whole array and come before its
 * rows. Every row is then validated like a nested fieldset, with its index in
 * the path, whatever the array's checks said.
 *
 * A field whose `submitWhen` is false has no key in the output but is still
 * validated. A false `validateWhen` skips the field's checks and those in its
 * rows. The schema runs unless both are false, since the output needs it.
 * A condition that throws is a failure, and nothing else of its field runs.
 *
 * Fields start in the order they are declared, without waiting for the
 * asynchronous checks and schemas of the ones before them. Issues and failures come in
 * that order too, whichever settles first. The result is a promise only when a
 * check from `validateAsync` or a schema returned one, so look before awaiting it.
 *
 * The output has new objects for the fieldset and the ones nested in it, and
 * new arrays for the `each` fields. A schema field holds its schema's output
 * there, and any other field the very value it was given. Values the fieldset
 * doesn't declare are left out.
 *
 * With `keys`, only those top-level fields and groups are validated and in the
 * output. Pass all the values anyway. A check or condition in scope reads the
 * ones beside it even when they are out of scope, so a field gets the same
 * issues as when everything is validated.
 *
 * It writes nothing, and what a check or schema throws is in the result.
 * Aborting doesn't interrupt a schema or a check that ignores the signal, so
 * the promise waits for it and then says `cancelled`. An abort can still land
 * just before the caller resumes, so look at the signal again before writing
 * the result to a form.
 *
 * ```ts
 * const order = { note: field(""), item: { count: schemaField(countSchema, "1") } };
 * const result = await validateFieldset(order, { note: "", item: { count: "2" } });
 * if (result.status === "valid") save(result.output); // { note: "", item: { count: 2 } }
 * ```
 */
export function validateFieldset<T extends Fieldset>(
  fieldset: T & CheckSiblings<T>,
  values: FieldsetInput<T>,
  options?: ValidateFieldsetOptions,
): FieldsetResult<FieldsetOutput<T>> | Promise<FieldsetResult<FieldsetOutput<T>>>;
export function validateFieldset<T extends Fieldset, const Keys extends readonly (keyof T & string)[]>(
  fieldset: T & CheckSiblings<T>,
  values: FieldsetInput<T>,
  options: ValidateScopeOptions<Keys>,
): FieldsetResult<ScopedOutput<T, Keys>> | Promise<FieldsetResult<ScopedOutput<T, Keys>>>;
export function validateFieldset<T extends Fieldset>(
  fieldset: T,
  values: FieldsetInput<T>,
  { signal, keys, signalFor, waits, skip }: ValidateFieldsetOptions | ValidateScopeOptions<readonly string[]> = {},
): FieldsetResult<FieldsetOutput<T>> | Promise<FieldsetResult<FieldsetOutput<T>>> {
  const entries: Entry[] = [];
  const pending: Promise<void>[] = [];
  const aborted = () => signal?.aborted === true;

  const add = (output: unknown): Entry => {
    const entry: Entry = { output, refused: false, issues: [], failures: [] };
    entries.push(entry);
    return entry;
  };

  /** Runs the schema of one field and then its checks, up to the first of them that fails. */
  const start = (field: Field<unknown>, value: unknown, siblings: object, path: FieldsetPath, checks: boolean): Entry => {
    const entry = add(value);
    if (skip?.(path)) return entry;
    const signalOf = () => signalFor?.(String(path[0])) ?? signal;
    // Before the schema, whose promise the caller may have to give up on before the checks start.
    let ownSignal = checks && isAsyncField(field) ? signalOf() : signal;

    const record = (found: readonly CheckFailure[]) => {
      for (const failure of found) {
        if (failure.source === "thrown") entry.failures.push({ path, cause: failure.cause });
        else if (failure.inside) entry.issues.push({ source: "returned", path: [...path, ...failure.inside], error: failure.error, from: path });
        else entry.issues.push({ source: "returned", path, error: failure.error });
      }
    };
    const check = (): Promise<void> | undefined => {
      // The schema may have aborted, or something else while it ran.
      if (!checks || ownSignal?.aborted) return undefined;
      const found: StartedChecks = isAsyncField(field)
        ? field["~async"].start(field, value, siblings, ownSignal, waits)
        : checkField(field, value, siblings);
      if ("then" in found) return found.then(record);
      record(found);
      return undefined;
    };
    const accept = (result: StandardSchemaV1.Result<unknown>): Promise<void> | undefined => {
      if (!result.issues) {
        entry.output = result.value;
        return check();
      }
      // The schema refused the value even if its list is empty.
      entry.refused = true;
      for (const issue of result.issues) {
        entry.issues.push({ source: "schema", path: [...path, ...issuePath(issue)], issue });
      }
      return undefined;
    };
    const fail = (cause: unknown) => { entry.failures.push({ path, cause }); };
    try {
      let started: Promise<void> | undefined;
      if (isSchemaField(field)) {
        const result = parseField(field, value);
        // `instanceof` would miss another realm's promise and pass it on as an output of undefined.
        if ("then" in result) {
          if (checks && field.checks.length > 0) ownSignal = signalOf();
          started = Promise.resolve(result).then(accept).catch(fail);
        } else started = accept(result);
      } else started = check();
      if (started) pending.push(started);
    } catch (cause) {
      fail(cause);
    }
    return entry;
  };

  /** Fails a group or an array that the values don't have, since there is nothing to check in it. */
  const misshapen = (path: FieldsetPath, needs: string): (() => undefined) => {
    const name = path.length > 0 ? `"${path.map(String).join(".")}"` : "The fieldset";
    add(undefined).failures.push({ path, cause: new Error(`${name} needs ${needs}.`) });
    return () => undefined;
  };

  /**
   * Starts one field or group and returns what reads its output once everything
   * has settled, or undefined to leave the key out. `checks` is false inside an
   * `each` field whose `validateWhen` is.
   */
  const visit = (
    node: Field<unknown> | Fieldset,
    value: unknown,
    siblings: object,
    path: FieldsetPath,
    checks: boolean,
  ): (() => unknown) | undefined => {
    if (!isField(node)) return walk(node, value, path, checks);
    let submits: boolean;
    try {
      submits = holds(node["~submitWhen"], value, siblings);
      checks &&= holds(node["~validateWhen"], value, siblings);
    } catch (cause) {
      add(undefined).failures.push({ path, cause });
      return undefined;
    }
    // A condition may have aborted.
    if (aborted() || (!submits && !checks)) return undefined;
    const read = visitField(node, value, siblings, path, checks);
    return submits ? read : undefined;
  };

  const visitField = (
    node: Field<unknown>,
    value: unknown,
    siblings: object,
    path: FieldsetPath,
    checks: boolean,
  ): (() => unknown) => {
    if (!isEachField(node)) {
      const entry = start(node, value, siblings, path, checks);
      return () => entry.output;
    }
    if (!Array.isArray(value)) return misshapen(path, "an array of rows");
    const rows: readonly unknown[] = value;
    start(node, rows, siblings, path, checks);
    const readers: (() => unknown)[] = [];
    // `entries` also visits a hole, which `map` would skip.
    for (const [index, row] of rows.entries()) {
      if (aborted()) break;
      readers.push(walk(node.row, row, [...path, index], checks));
    }
    return () => readers.map((read) => read());
  };

  /** Does the same for all the fields of `node`. */
  const walk = (node: Fieldset, held: unknown, path: FieldsetPath, checks: boolean): (() => unknown) => {
    if (!isObject(held)) return misshapen(path, "an object of values");
    const readers: (readonly [string, () => unknown])[] = [];
    for (const [key, child] of Object.entries(node)) {
      if (aborted()) break;
      const read = visit(child, own(held, key), held, [...path, key], checks);
      if (read) readers.push([key, read]);
    }
    // `fromEntries` defines each key, so a field named `__proto__` can't change the prototype.
    return () => Object.fromEntries(readers.map(([key, read]) => [key, read()]));
  };

  // Only the declarations are narrowed. `walk` still passes every value on as a sibling.
  const scope = keys ? Object.fromEntries(Object.entries(fieldset).filter(([key]) => keys.includes(key))) : fieldset;
  const read = walk(scope, values, [], true);
  const finish = (): FieldsetResult<FieldsetOutput<T>> => {
    if (aborted()) return { status: "cancelled" };
    const issues = entries.flatMap((entry) => entry.issues);
    const failures = entries.flatMap((entry) => entry.failures);
    if (failures.length > 0) return { status: "failed", failures, issues };
    if (entries.some((entry) => entry.refused) || issues.length > 0) return { status: "invalid", issues };
    // `walk` followed the declared tree, which the overloads narrow to `keys`, and every schema returned its own output.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return { status: "valid", output: read() as FieldsetOutput<T> };
  };
  return pending.length > 0 ? Promise.all(pending).then(finish) : finish();
}
