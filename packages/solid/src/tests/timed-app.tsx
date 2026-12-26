import { fieldTiming } from "../../../core/src/define/field-timing.js";
import { withTimedValidation } from "../../../core/src/define/with-validation.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { createFieldPending, createForm, define, field, pipe, withFields, withRows } from "../index.js";
import { version } from "./solid.js";

/** Settles each check that has started, by hand. */
export const answers: (() => void)[] = [];
const ask = validateAsync((_value: string) =>
  new Promise<undefined>((resolve) => { answers.push(() => { resolve(undefined); }); }));
const signup = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({ fields: { name: field("", ask) } });

const createSignup = () => createForm(signup);
export type SignupForm = ReturnType<typeof createSignup>;

export function TimedApp(props: { readonly onForm?: (form: SignupForm) => void }) {
  const form = createSignup();
  props.onForm?.(form);
  const pending = createFieldPending(form.field("name"));
  return <p>{pending() ? "checking" : "idle"}</p>;
}

/** What the server renders for `TimedApp`, whether or not a check has started. */
export const timedHtml = `<p ${{ "2": "_hk=0", "1.9": 'data-hk="00"', "1.8": 'data-hk="0-0"' }[version]}>idle</p>`;
