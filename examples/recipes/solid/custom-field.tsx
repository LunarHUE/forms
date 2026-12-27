// Build an input of your own. It takes a field's handle and reads it with createFieldState.
import {
  createFieldState,
  createForm,
  define,
  field,
  handleSubmit,
  pipe,
  type StateHandle,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

function Rating(props: { readonly handle: StateHandle<number>; readonly legend: string }) {
  // The handle is read once, since this form never gives the component another one.
  const { handle } = props;
  const state = createFieldState(handle);
  const name = createUniqueId();
  return (
    <fieldset onFocusOut={() => handle.setTouched()}>
      <legend>{props.legend}</legend>
      {[1, 2, 3, 4, 5].map((score) => (
        <label>
          <input type="radio" name={name} checked={state().value === score} onChange={() => handle.setValue(score)} />
          {score}
        </label>
      ))}
      <Show when={state().errors.length > 0}>
        <p role="alert">{state().errors[0]?.message}</p>
      </Show>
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
  const form = createForm(review);
  return (
    <form onSubmit={handleSubmit(form)}>
      <Rating handle={form.field("rating")} legend="How was it?" />
      <button type="submit">Send review</button>
    </form>
  );
}
