// Build an input of your own. It takes a field's handle and reads it with useFieldState.
import {
  define,
  errorId,
  field,
  handleSubmit,
  pipe,
  type StateHandle,
  type TimedHandle,
  useFieldState,
  useForm,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-react";
import { type FocusEvent, useId } from "react";

// A form with timed checks also has `handleBlur` on its top-level fields, which can run the first check.
type RatingHandle = StateHandle<number> & Partial<Pick<TimedHandle<number>, "handleBlur">>;

function Rating({ handle, legend }: { readonly handle: RatingHandle; readonly legend: string }) {
  const { value, errors } = useFieldState(handle);
  const id = useId();
  const invalid = errors.length > 0;
  const leave = ({ currentTarget, relatedTarget }: FocusEvent<HTMLFieldSetElement>) => {
    // Focus only moved to another part of the group.
    if (currentTarget.contains(relatedTarget)) return;
    if (handle.handleBlur) handle.handleBlur();
    else handle.setTouched();
  };
  // With the tabIndex, a press on a label keeps the focus in the group.
  return (
    <fieldset
      role="radiogroup"
      tabIndex={-1}
      aria-invalid={invalid}
      aria-describedby={invalid ? errorId(id) : undefined}
      onBlur={leave}
    >
      <legend>{legend}</legend>
      {[1, 2, 3, 4, 5].map((score) => (
        <label key={score}>
          <input type="radio" name={id} checked={value === score} onChange={() => handle.setValue(score)} />
          {score}
        </label>
      ))}
      {invalid && <p id={errorId(id)} role="alert">{errors[0]?.message}</p>}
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
