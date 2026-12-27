// Bind native inputs with textProps and checkboxProps, and connect a field's label, description and errors.
import {
  checkboxProps,
  createForm,
  define,
  field,
  handleSubmit,
  pipe,
  textProps,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-solid";
import { Show } from "solid-js";

const isEmail = validate((value: string) => (value.includes("@") ? undefined : { message: "Enter an email address." }));

const defineForm = pipe(define, withFields, withValidation);

const newsletter = defineForm({
  fields: { email: field("", isEmail), weekly: field(true) },
  onSubmit: (values) => console.log(values),
});

export default function Newsletter() {
  const form = createForm(newsletter);
  return (
    <form onSubmit={handleSubmit(form)} novalidate>
      <form.Field name="email">
        {/* The field's value and errors are getters, so don't destructure them. */}
        {(email) => (
          <>
            <label for={email.id}>Email</label>
            <input type="email" {...textProps(email, { describedBy: email.descriptionId })} />
            <p id={email.descriptionId}>We send one email a week at most.</p>
            {/* While there are errors, textProps puts errorId in aria-describedby after descriptionId. */}
            <Show when={email.errors.length > 0}>
              <p id={email.errorId}>{email.errors[0]?.message}</p>
            </Show>
          </>
        )}
      </form.Field>

      <form.Field name="weekly">
        {(weekly) => <label><input {...checkboxProps(weekly)} /> Send it weekly</label>}
      </form.Field>

      <button type="submit">Subscribe</button>
    </form>
  );
}
