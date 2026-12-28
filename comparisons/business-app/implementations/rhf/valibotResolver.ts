import { type FieldErrors, type FieldValues, get, type Resolver, set } from "react-hook-form";
import * as v from "valibot";

/** Validates with a schema and gives the submit handler the schema's output. */
export const valibotResolver =
  <Values extends FieldValues, Data>(schema: v.GenericSchema<Values, Data>): Resolver<Values, unknown, Data> =>
  (values) => {
    const result = v.safeParse(schema, values);
    if (result.success) return { values: result.output, errors: {} };
    const errors: FieldErrors<Values> = {};
    const add = (path: string, messages: readonly string[]) => set(errors, path, { type: "valibot", message: messages[0] });
    // Issues without a path, or with one that has no dotted name, are about the form.
    const { root, other, nested = {} } = v.flatten(result.issues);
    const general = root ?? other;
    if (general) add("root", general);
    for (const [name, messages] of Object.entries<readonly string[] | undefined>(nested)) {
      // React Hook Form keeps an error about a list itself under `root`, beside the errors of its rows.
      if (messages) add(Array.isArray(get(values, name)) ? `${name}.root` : name, messages);
    }
    return { values: {}, errors };
  };
