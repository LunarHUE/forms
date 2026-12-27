// Build an input of your own. It takes a field's handle and reads it with createFieldState.
import {
  createFieldState,
  createForm,
  define,
  errorId,
  field,
  handleSubmit,
  pipe,
  type StateHandle,
  type TimedHandle,
  validate,
  withFields,
  withValidation,
} from "@lunarhue/forms-solid";
import { createUniqueId, Show } from "solid-js";

// A form with timed checks also has `handleBlur` on its top-level fields, which can run the first check.
type RatingHandle = StateHandle<number> & Partial<Pick<TimedHandle<number>, "handleBlur">>;

function Rating(props: { readonly handle: RatingHandle; readonly legend: string }) {
  // The handle is read once, since this form never gives the component another one.
  const { handle } = props;
  const state = createFieldState(handle);
  // Solid's own id can be a single character, which the page may use elsewhere.
  const id = `rating-${createUniqueId()}`;
  const invalid = () => state().errors.length > 0;
  const leave = (event: FocusEvent & { readonly currentTarget: HTMLFieldSetElement }) => {
    const { currentTarget, relatedTarget } = event;
    // Focus only moved to another part of the group.
    if (relatedTarget instanceof Node && currentTarget.contains(relatedTarget)) return;
    if (handle.handleBlur) handle.handleBlur();
    else handle.setTouched();
  };
  // With the tabindex, a press on a label keeps the focus in the group.
  return (
    <fieldset
      role="radiogroup"
      tabindex="-1"
      aria-invalid={invalid() ? "true" : undefined}
      aria-describedby={invalid() ? errorId(id) : undefined}
      onFocusOut={leave}
    >
      <legend>{props.legend}</legend>
      {[1, 2, 3, 4, 5].map((score) => (
        <label>
          <input type="radio" name={id} checked={state().value === score} onChange={() => handle.setValue(score)} />
          {score}
        </label>
      ))}
      <Show when={invalid()}>
        <p id={errorId(id)} role="alert">{state().errors[0]?.message}</p>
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
