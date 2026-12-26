import type { Field, FieldCondition } from "../fields/field.js";
import type { ReadingField } from "./check.js";
import { dependsOn, type CheckNames, type DependentField } from "./dependencies.js";

/** A field that may be left out of the output. */
export interface ConditionalField {
  readonly "~submitWhen": readonly FieldCondition[];
}

/** What a condition step adds to the names and reads of `validateWith`. */
type ReadsSiblings<Name extends string, Values> = DependentField<Name> & ReadingField<Values>;

function condition(
  key: "~submitWhen" | "~validateWhen",
  names: readonly [string, ...string[]],
  test: FieldCondition,
): (field: Field<unknown>) => unknown {
  const depend = dependsOn(...names);
  return (target) => ({ ...depend(target), [key]: [...(target[key] ?? []), test] });
}

/**
 * Makes the step that submits a field only while `test` is true. Otherwise
 * `validateFieldset` leaves the key out of the output, so the key is optional
 * there. The form keeps the value, and the field is still validated. Add
 * `validateWhen` to stop that too.
 *
 * `test` gets the field's own value and the fields beside it, named and typed
 * as in `validateWith`. They hold edited values, not a schema's output. With
 * several `submitWhen` steps, all of them have to be true.
 *
 * ```ts
 * const custom = (_token: string, { source }: { source: string }) => source === "custom";
 * const provider = {
 *   source: field("default"),
 *   token: field("", submitWhen(["source"], custom), validateWhen(["source"], custom), validate(required)),
 * };
 * ```
 */
export function submitWhen<V, Values extends object, Name extends keyof Values & string>(
  names: readonly [Name, ...Name[]] & CheckNames<Values, Name>,
  test: (value: V, values: Values) => boolean,
): <F extends Field<V>>(field: F) => F & ReadsSiblings<Name, Values> & ConditionalField {
  // `condition` copies the field and adds what the type says, which it can't express.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return condition("~submitWhen", names, test) as <F extends Field<V>>(
    field: F,
  ) => F & ReadsSiblings<Name, Values> & ConditionalField;
}

/**
 * Makes the step that runs a field's checks only while `test` is true. It
 * takes the same arguments as `submitWhen`, and all such steps have to be true.
 * On an `each` field it also covers the checks inside the rows.
 *
 * A field that is still submitted runs its schema either way, and the schema
 * can refuse the value. Without the schema there is no output of the type the
 * field declares. When `submitWhen` is false too, nothing runs.
 *
 * Only `validateFieldset` reads the condition. `checkField` and
 * `validateFields` run the checks regardless.
 */
export function validateWhen<V, Values extends object, Name extends keyof Values & string>(
  names: readonly [Name, ...Name[]] & CheckNames<Values, Name>,
  test: (value: V, values: Values) => boolean,
): <F extends Field<V>>(field: F) => F & ReadsSiblings<Name, Values> {
  // As in `submitWhen`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return condition("~validateWhen", names, test) as <F extends Field<V>>(field: F) => F & ReadsSiblings<Name, Values>;
}
