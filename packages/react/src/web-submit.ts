import { type SubmitTarget, type WebSubmit, type WebSubmitOptions, webSubmit } from "@lunarhue/forms-core";
import { useEffect, useLayoutEffect, useState } from "react";

/** `webSubmit` for whichever form and fallback `update` got last. */
function link<Call extends readonly [unknown?]>(form: SubmitTarget<Call>, fallback: Call[0]) {
  const latest = { form, fallback };
  // `useWebSubmit` has checked the fallback.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const options = [latest] as unknown as WebSubmitOptions<Call>;
  return {
    web: webSubmit<Call>({ submit: (...call) => latest.form.submit(...call) }, ...options),
    update(this: void, nextForm: SubmitTarget<Call>, nextFallback: Call[0]) {
      latest.form = nextForm;
      latest.fallback = nextFallback;
    },
  };
}

/** React before 19 warns about a layout effect on the server, where neither kind runs. */
const useBrowserLayoutEffect = typeof document === "undefined" ? useEffect : useLayoutEffect;

/**
 * Connects a form to its `<form>` element and gives each submit button typed
 * arguments, which are what the form's `submit` takes.
 *
 * ```tsx
 * const { handleSubmit, submitProps } = useWebSubmit(form);
 * return (
 *   <form onSubmit={handleSubmit}>
 *     <button {...submitProps()}>Save</button>
 *   </form>
 * );
 * ```
 *
 * The `submit` of a form from `define` takes no arguments, so neither does
 * `submitProps`. Any object whose `submit` takes one argument works too, and
 * then each button gives its own, as `submitProps("draft")`.
 *
 * Enter uses the form's default button. After `requestSubmit()` without a
 * button, and for a button without `submitProps`, the form submits with
 * `fallback`, `useWebSubmit(form, { fallback: "draft" })`. It is required when
 * `submit` needs an argument. The latest render's `fallback` is used.
 *
 * The result is the same object on every render. The arguments stay in memory,
 * not in the button's attributes. If two buttons share the result of one
 * `submitProps` call, one that loses it keeps its arguments until both have.
 */
export function useWebSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...[options]: WebSubmitOptions<Call>
): WebSubmit<Call, HTMLButtonElement | HTMLInputElement> {
  const fallback = options?.fallback;
  const [{ web, update }] = useState(() => link(form, fallback));
  useBrowserLayoutEffect(() => update(form, fallback), [update, form, fallback]);
  return web;
}
