// Bind native inputs with textProps and checkboxProps, and show a field's errors.
import {
  checkboxProps,
  define,
  errorId,
  field,
  handleSubmit,
  pipe,
  textProps,
  useForm,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-react";

const isEmail = validate((value: string) => (value.includes("@") ? undefined : { message: "Enter an email address." }));

const defineForm = pipe(define, withFields, withValidation);

const newsletter = defineForm({
  fields: { email: field("", isEmail), weekly: field(true) },
  onSubmit: (values) => console.log(values),
});

export default function Newsletter() {
  const form = useForm(newsletter);
  return (
    <form onSubmit={handleSubmit(form)} noValidate>
      <label htmlFor="email">Email</label>
      <form.Field name="email">
        {(email) => (
          <>
            <input type="email" {...textProps(email, { id: "email" })} />
            {/* textProps points aria-describedby at errorId(id) while there are errors. */}
            {email.errors.length > 0 && <p id={errorId("email")}>{email.errors[0]?.message}</p>}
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
