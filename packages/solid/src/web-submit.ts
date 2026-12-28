import { type SubmitTarget, type WebSubmit, type WebSubmitOptions, webSubmit } from "@lunarhue/forms-core";
import { getOwner, onCleanup } from "solid-js";

/**
 * Connects a form to its `<form>` element and gives each submit button typed
 * arguments, which are what the form's `submit` takes. Call it once for each
 * form, in the component body.
 *
 * ```tsx
 * const { handleSubmit, submitProps } = createWebSubmit(form);
 * return (
 *   <form onSubmit={handleSubmit}>
 *     <button {...submitProps("draft")}>Save</button>
 *     <button {...submitProps("publish")}>Publish</button>
 *   </form>
 * );
 * ```
 *
 * The `submit` of a form from `define` takes no arguments, and neither does
 * its `submitProps`.
 *
 * Enter uses the form's default button. After `requestSubmit()` without a
 * button, and for a button without `submitProps`, the form submits with
 * `fallback`, `createWebSubmit(form, { fallback: "draft" })`. It is required
 * when `submit` needs an argument. It is read on each submit, so a getter can
 * return a signal's value.
 *
 * The arguments stay in memory, not in the button's attributes. Spread the
 * props in JSX, so that a button which loses them also loses its arguments.
 */
export function createWebSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...options: WebSubmitOptions<Call>
): WebSubmit<Call, HTMLButtonElement | HTMLInputElement> {
  const { handleSubmit, submitProps } = webSubmit(form, ...options);
  return {
    handleSubmit,
    submitProps: (...call) => ({
      type: "submit",
      // Solid never calls a ref with null, so whatever reads this, such as a spread, unlinks the
      // button when it runs again or is disposed. Each read gets a new ref, because Solid 2 calls
      // a ref again only if it is another one, and Solid 1 also reads it in an effect that never calls it.
      get ref() {
        const { ref } = submitProps(...call);
        if (getOwner()) onCleanup(() => ref(null));
        return ref;
      },
    }),
  };
}
