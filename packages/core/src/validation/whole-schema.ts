import type { Field } from "../fields/field.js";
import type { Fieldset } from "../fields/fieldset.js";
import { issuePath } from "../fields/schema.js";
import { hasOwn, isPlainObject, own, sameAt, sameEntries } from "../internal/equality.js";
import type { CheckPart } from "../internal/form-state.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { PlatformAbortSignal } from "../value.js";
import { type CheckBatch, type FieldsetIssue, type FieldsetPath, type FieldsetResult, validateFieldset } from "./fieldset.js";
import { childAt } from "./child-at.js";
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
  readonly parts?: readonly CheckPart[] | undefined;
  readonly skip?: ((path: FieldsetPath) => boolean) | undefined;
}

type Result = FieldsetResult<unknown>;
type Refused = Map<string, Set<string>> | undefined;

/** A schema may report an index as a string. */
const idOf = (path: FieldsetPath): string => JSON.stringify(path.map(String));

const isField = (node: unknown): node is Field<unknown> => typeof node === "object" && node !== null && own(node, "~field") === true;
const threw = (cause: unknown): Answer => ({ cause });

/**
 * Makes the `validateFieldset` of one form whose `schema` validates all the
 * fields but those named in `extras`. The schema gets the values without the
 * extras, and its output is the form's, with the output of the extras added.
 *
 * It is the first step of each field it covers. A field, or one in a group or
 * row, that has an issue from the schema doesn't run its own checks. The
 * others do, once the schema has settled. An issue on a group or on the form
 * stops no field. When the schema throws, only the extras run their checks.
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
  /** The entries of the extras, or all the others. */
  const pick = (values: unknown, extra: boolean) => Object.entries(values ?? {}).filter(([key]) => isExtra(key) === extra);
  /** By field, what its own checks last found, in which values and for which of its parts. */
  const known = new Map<string, { readonly input: object; readonly parts: readonly CheckPart[]; readonly refused: string; readonly issues: readonly FieldsetIssue[] }>();

  /** Group rejected paths by top-level field. An absent map means the schema threw. */
  const refusedBy = (issues: readonly FieldsetIssue[]): Refused => {
    const refused = new Map<string, Set<string>>();
    for (const { path } of issues) {
      const key = String(path[0]);
      if (key === formLevel) continue;
      // Only the deepest field skips its checks. Its parent array can still run its own.
      let node: unknown = fields;
      let owner = 0;
      for (const [at, segment] of path.entries()) {
        node = childAt(node, segment);
        if (node === undefined) break;
        if (isField(node)) owner = at + 1;
      }
      if (!owner) continue;
      let paths = refused.get(key);
      if (!paths) refused.set(key, (paths = new Set()));
      paths.add(idOf(path.slice(0, owner)));
    }
    return refused;
  };

  const refusedIn = (key: string, refused: Refused): string =>
    !refused && !isExtra(key) ? "all" : [...(refused?.get(key) ?? [])].join("\n");

  /** Tells whether nothing that the checks of the field read has changed since they last settled. */
  const isKnown = (key: string, input: object, refused: Refused, parts: readonly CheckPart[]): boolean => {
    const last = known.get(key);
    if (last?.refused !== refusedIn(key, refused) || !sameEntries(last.parts, parts)) return false;
    const reads = Object.keys(own(own(fields, key) ?? {}, "~dependsOn") ?? {});
    return [key, ...reads].every((name) => sameAt(last.input, input, name));
  };

  const checkOwn = (checked: Fieldset, input: object, options: Options, refused: Refused): Result | Promise<Result> => {
    const { keys = Object.keys(checked), waits, parts = [] } = options;
    // Only an edit has `waits`. Anything else is there to run the checks.
    if (waits && keys.every((key) => isKnown(key, input, refused, parts))) {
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
          known.set(key, { input, parts, refused: refusedIn(key, refused), issues: issues.filter(({ path }) => path[0] === key) });
        }
      }
      return result;
    };
    const isRefused = (path: FieldsetPath) => !isExtra(String(path[0])) && (!refused || refused.get(String(path[0]))?.has(idOf(path)) === true);
    const skip = (path: FieldsetPath) => options.skip?.(path) === true || isRefused(path);
    // `withSchema` checked the types of the fields against each other.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const result = validateFieldset(checked, input as never, { ...options, signalFor, skip } as never) as Result | Promise<Result>;
    return result instanceof Promise ? result.then(keep) : keep(result);
  };

  const parse = (input: object): Answer | Promise<Answer> => {
    try {
      const result = schema["~standard"].validate(Object.fromEntries(pick(input, false)));
      return "then" in result ? Promise.resolve(result).catch(threw) : result;
    } catch (cause) {
      return threw(cause);
    }
  };

  /** Adds the output of the extras to the schema's. The types allow neither error. */
  const merge = (output: unknown, checked: unknown): unknown => {
    if (Object.keys(extras).length === 0) return output;
    if (!isPlainObject(output)) throw misuse("The schema's output has to be a plain object to add a field to it in merge.");
    const added = pick(checked, true);
    for (const [key] of added) if (hasOwn(output, key)) throw misuse(`"${key}" is a field that merge adds, and it is also in the schema's output.`);
    return { ...output, ...Object.fromEntries(added) };
  };

  const placed = (issue: StandardSchemaV1.Issue): FieldsetIssue => {
    const path = issuePath(issue);
    const first = String(path[0]);
    // The timings and forms compare the first segment with a field's name.
    return { source: "schema", issue, reads: names, path: path.length > 0 && names.includes(first) ? [first, ...path.slice(1)] : [formLevel, ...path] };
  };

  interface BatchAnswer {
    readonly answer: Answer | Promise<Answer>;
    placement?: { issues: FieldsetIssue[]; refused: Refused };
  }

  const validate = (checked: Fieldset, input: object, options: Options = {}): Result | Promise<Result> => {
    const { signal, keys, batch } = options;
    const inScope = (key: string) => !keys || keys.includes(key);
    const full = Object.keys(checked).every(inScope);
    const finish = (result: Result, answer: Answer | undefined, schemaIssues: readonly FieldsetIssue[]): Result => {
      if (result.status === "cancelled" || signal?.aborted) return { status: "cancelled" };
      const issues = "issues" in result ? [...result.issues] : [];
      const failures = "failures" in result ? [...result.failures] : [];
      let refused = result.status === "invalid";
      let output: unknown;
      if (answer && "cause" in answer) failures.push({ path: [], cause: answer.cause });
      else if (answer?.issues) {
        const found = schemaIssues.filter(({ path: [key] }) => inScope(String(key)));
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

    // Keep the placement with this parse. A reentrant edit can replace the
    // batch's input while an earlier promise still has fields waiting on it.
    const settle = (answer?: Answer, shared?: BatchAnswer): Result | Promise<Result> => {
      const failed = answer && "cause" in answer;
      let placement = shared?.placement;
      if (!placement) {
        const issues = failed ? [] : answer?.issues?.map(placed) ?? [];
        placement = { issues, refused: failed ? undefined : refusedBy(issues) };
        if (shared) shared.placement = placement;
      }
      const { issues, refused } = placement;
      const result = checkOwn(checked, input, options, refused);
      return result instanceof Promise ? result.then((settled) => finish(settled, answer, issues)) : finish(result, answer, issues);
    };
    // An extra field alone needs nothing from the schema.
    if (signal?.aborted || (keys?.every(isExtra) ?? false)) return settle(undefined);
    // A listener may have written since the batch's first field.
    // Only this puts an answer in a batch.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const shared: BatchAnswer = batch && batch.input === input ? (batch.answer as BatchAnswer) : { answer: parse(input) };
    const { answer } = shared;
    if (batch) Object.assign(batch, { input, answer: shared });
    if (!(answer instanceof Promise)) return settle(answer, shared);
    // The caller has to know the signals now, to abort what hasn't started yet.
    const { signalFor } = options;
    const signals = signalFor && (keys ?? Object.keys(checked)).map((key) => signalFor(key));
    return answer.then((settled) => {
      // Every field was checked again meanwhile, so nothing needs the answer.
      if (signals?.length && signals.every(({ aborted }) => aborted)) return { status: "cancelled" };
      return settle(settled, shared);
    });
  };
  // The definition's types say what the output is. The callers only pass it on.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return validate as unknown as typeof validateFieldset;
}
