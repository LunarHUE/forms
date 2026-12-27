// Ask the server about a value once typing pauses for 300 ms. The length check
// runs at once, and the request only starts for values that pass it.
import {
  debounce,
  define,
  field,
  fieldTiming,
  pipe,
  validate,
  validateAsync,
  withFields,
  withTimedValidation,
  type AsyncCheckContext,
} from "@lunarhue/forms-core";

const longEnough = validate((name: string) => (name.length < 3 ? { message: "Use at least 3 characters" } : undefined));

// An edit aborts `signal`, so an outdated request stops.
const available = async (name: string, { signal }: AsyncCheckContext) => {
  const response = await fetch(`/api/usernames/${encodeURIComponent(name)}`, { signal: signal ?? null });
  // This API answers 404 for a name that nobody has.
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error("Could not check the username");
  return { message: "Already taken" };
};

const defineForm = pipe(define, withFields, withTimedValidation(fieldTiming({ on: "input" })));

export const signup = defineForm({
  fields: {
    username: field("", longEnough, debounce(300, validateAsync(available))),
  },
});
