import type { Fieldset } from "../fields/fieldset.js";
import { issuePath } from "../fields/schema.js";
import { hasOwn, isPlainObject, own, sameAt } from "../internal/equality.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { type CheckBatch, type FieldsetIssue, type FieldsetResult, validateFieldset } from "./fieldset.js";
import type { CheckWaits } from "./validate-async.js";

/** The field that has the issues a schema puts on no other. It has no value. */
export const formLevel = "";

/** What a schema said about the values, or what it threw. */
type Answer = StandardSchemaV1.Result<unknown> | { readonly cause: unknown };

/** The options that `checkOutput` and `createFieldsetTiming` pass. */
interface Options {
  readonly signal?: PlatformAbortSignal | undefined;
  readonly keys?: readonly string[] | undefined;
  readonly signalFor?: ((key: string) => PlatformAbortSignal) | undefined;
  readonly waits?: CheckWaits | undefined;
  readonly batch?: CheckBatch | undefined;
}

type Result = FieldsetResult<unknown>;

const threw = (cause: unknown): Answer => ({ cause });

/**
 * Makes the `validateFieldset` of one form whose `schema` validates all the
 * fields but those named in `extras`. The checks of the fields run as usual.
 * The schema gets the values without the extras, and its output is the form's,
 * with the output of the extras added.
 *
 * The schema runs once for each submit, `validate`, blur and edit, however many
 * fields that checks again. After an edit it may change the issues of every
 * field, so the timing asks for all that had their first check. The checks of a
 * field whose value and dependencies are the same don't run again for that,
 * unless they were aborted before they had an answer.
 *
 * An issue that isn't in one of the schema's fields goes to `formLevel`, which
 * is then the first segment of its path.
 *
 * Validating only some fields has no output, since the schema makes it whole.
 */
export function validateWhole(schema: StandardSchemaV1, fields: Fieldset, extras: Fieldset): typeof validateFieldset {
  const isExtra = (key: string) => hasOwn(extras, key);
  const names = Object.keys(fields).filter((key) => !isExtra(key));
  /** By field, what its own checks last found, and in which values. */
  const known = new Map<string, { readonly input: object; readonly issues: readonly FieldsetIssue[] }>();

  /** Tells whether nothing that the checks of the field read has changed since they last settled. */
  const isKnown = (key: string, input: object): boolean => {
    const last = known.get(key);
    const reads = Object.keys(own(own(fields, key) ?? {}, "~dependsOn") ?? {});
    return last !== undefined && [key, ...reads].every((name) => sameAt(last.input, input, name));
  };

  const checkOwn = (checked: Fieldset, input: object, options: Options): Result | Promise<Result> => {
    const { keys = Object.keys(checked), waits } = options;
    // Only an edit has `waits`. Anything else is there to run the checks.
    if (waits && keys.every((key) => isKnown(key, input))) {
      const issues = keys.flatMap((key) => known.get(key)?.issues ?? []);
      return issues.length > 0 ? { status: "invalid", issues } : { status: "valid", output: {} };
    }
    const signals = new Map<string, PlatformAbortSignal>();
    const { signalFor: make } = options;
    const signalFor = make && ((key: string) => {
      const signal = make(key);
      signals.set(key, signal);
      return signal;
    });
    const keep = (result: Result): Result => {
      if (result.status === "valid" || result.status === "invalid") {
        const issues = "issues" in result ? result.issues : [];
        for (const key of keys) {
          // An aborted check says nothing, and neither does a delay that the abort ended.
          if (signals.get(key)?.aborted) continue;
          known.set(key, { input, issues: issues.filter(({ path }) => path[0] === key) });
        }
      }
      return result;
    };
    // `withSchema` checked the types of the fields against each other.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const result = validateFieldset(checked, input as never, { ...options, signalFor } as never) as Result | Promise<Result>;
    return result instanceof Promise ? result.then(keep) : keep(result);
  };

  const parse = (input: object): Answer | Promise<Answer> => {
    try {
      const result = schema["~standard"].validate(Object.fromEntries(Object.entries(input).filter(([key]) => !isExtra(key))));
      return "then" in result ? Promise.resolve(result).catch(threw) : result;
    } catch (cause) {
      return threw(cause);
    }
  };

  /** Adds the output of the extras to the schema's. The types allow neither error. */
  const merge = (output: unknown, checked: unknown): unknown => {
    if (Object.keys(extras).length === 0) return output;
    if (!isPlainObject(output)) throw new Error("The schema's output has to be a plain object to add extraFields to it.");
    const added = Object.entries(isPlainObject(checked) ? checked : {}).filter(([key]) => isExtra(key));
    for (const [key] of added) if (hasOwn(output, key)) throw new Error(`"${key}" in extraFields is also in the schema's output.`);
    return { ...output, ...Object.fromEntries(added) };
  };

  const placed = (issue: StandardSchemaV1.Issue): FieldsetIssue => {
    const path = issuePath(issue);
    const first = String(path[0]);
    // The timings and forms compare the first segment with a field's name.
    return { source: "schema", issue, reads: names, path: path.length > 0 && names.includes(first) ? [first, ...path.slice(1)] : [formLevel, ...path] };
  };

  const validate = (checked: Fieldset, input: object, options: Options = {}): Result | Promise<Result> => {
    const { signal, keys, batch } = options;
    const inScope = (key: string) => !keys || keys.includes(key);
    const full = Object.keys(checked).every(inScope);
    const fieldResult = checkOwn(checked, input, options);

    const finish = (result: Result, answer: Answer | undefined): Result => {
      if (result.status === "cancelled" || signal?.aborted) return { status: "cancelled" };
      const issues = "issues" in result ? [...result.issues] : [];
      const failures = "failures" in result ? [...result.failures] : [];
      let refused = result.status === "invalid";
      let output: unknown;
      if (answer && "cause" in answer) failures.push({ path: [], cause: answer.cause });
      else if (answer?.issues) {
        const found = answer.issues.map(placed).filter(({ path: [key] }) => inScope(String(key)));
        issues.push(...found);
        // The schema refused the values even if its list is empty.
        refused ||= full || found.length > 0;
      } else if (answer && full && result.status === "valid") {
        try {
          output = merge(answer.value, result.output);
        } catch (cause) {
          failures.push({ path: [], cause });
        }
      }
      if (failures.length > 0) return { status: "failed", failures, issues };
      return refused ? { status: "invalid", issues } : { status: "valid", output };
    };

    // A check may have aborted. An extra field alone needs nothing from the schema.
    if (signal?.aborted || (keys?.every(isExtra) ?? false)) {
      return fieldResult instanceof Promise ? fieldResult.then((result) => finish(result, undefined)) : finish(fieldResult, undefined);
    }
    // A listener may have written since the batch's first field.
    // Only this puts an answer in a batch.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const answer = batch && batch.input === input ? (batch.answer as Answer | Promise<Answer>) : parse(input);
    if (batch) Object.assign(batch, { input, answer });
    return fieldResult instanceof Promise || answer instanceof Promise
      ? Promise.all([fieldResult, answer]).then(([result, settled]) => finish(result, settled))
      : finish(fieldResult, answer);
  };
  // The definition's types say what the output is. The callers only pass it on.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return validate as unknown as typeof validateFieldset;
}
