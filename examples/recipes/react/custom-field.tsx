// Build an input of your own. It takes a field's handle and reads it with useFieldState.
import {
  define,
  field,
  handleSubmit,
  pipe,
  type StateHandle,
  useFieldState,
  useForm,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-react";
import { useId } from "react";

function Rating({ handle, legend }: { readonly handle: StateHandle<number>; readonly legend: string }) {
  const { value, errors } = useFieldState(handle);
  const name = useId();
  return (
    <fieldset onBlur={() => handle.setTouched()}>
      <legend>{legend}</legend>
      {[1, 2, 3, 4, 5].map((score) => (
        <label key={score}>
          <input type="radio" name={name} checked={value === score} onChange={() => handle.setValue(score)} />
          {score}
        </label>
      ))}
      {errors.length > 0 && <p role="alert">{errors[0]?.message}</p>}
    </fieldset>
  );
}

const rated = validate((value: number) => (value > 0 ? undefined : { message: "Pick a rating." }));

const defineForm = pipe(define, withFields, withValidation);

const review = defineForm({
  fields: { rating: field(0, rated) },
  onSubmit: (values) => console.log(values),
});

export default function Review() {
  const form = useForm(review);
  return (
    <form onSubmit={handleSubmit(form)}>
      <Rating handle={form.field("rating")} legend="How was it?" />
      <button type="submit">Send review</button>
    </form>
  );
}
