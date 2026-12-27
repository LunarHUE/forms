/** What this needs of a form. */
export interface SubmitTarget<Call extends readonly [unknown?]> {
  readonly submit: (...call: Call) => Promise<unknown>;
}

/** A DOM submit event, or a framework's wrapper with the DOM event as `nativeEvent`, as in React. */
export interface WebSubmitEvent {
  readonly target: object | null;
  readonly currentTarget: object | null;
  readonly submitter?: object | null;
  readonly nativeEvent?: object;
  preventDefault(): void;
}

/** Props for the `<form>` element. */
export interface WebFormProps {
  readonly onSubmit: (event: WebSubmitEvent) => void;
}

/** Props for one submit button. Core has no DOM types, so the adapters fill in `Button`. */
export interface WebSubmitProps<Button extends object = object> {
  readonly type: "submit";
  /** Links the button to its arguments. Without a framework, call it with the element. */
  readonly ref: (element: Button | null) => void;
}

/** What to submit with when no button made with `submitProps` was used. It is read on each submit. */
export type WebSubmitOptions<Call extends readonly [unknown?]> = [] extends Call
  ? [options?: { readonly fallback?: Call[0] }]
  : [options: { readonly fallback: Call[0] }];

export interface WebSubmit<Call extends readonly [unknown?], Button extends object = object> {
  readonly formProps: WebFormProps;
  /** Takes what the form's `submit` takes. The form gets the same objects, not copies. */
  readonly submitProps: (...call: Call) => WebSubmitProps<Button>;
}

/**
 * Connects one mounted form to a `<form>` element and its typed submit
 * buttons. In React use `useWebSubmit`, and in Solid `createWebSubmit`.
 *
 * ```ts
 * const { formProps, submitProps } = webSubmit(form);
 * element.addEventListener("submit", formProps.onSubmit);
 * submitProps("draft").ref(saveButton);
 * submitProps("publish").ref(publishButton);
 * ```
 *
 * The submit event's `submitter` picks the arguments, so Enter uses the form's
 * default button, as in any web form. The arguments stay in memory. Nothing is
 * written to the button's `name`, `value` or dataset.
 *
 * `submitter` is null after `requestSubmit()`, and after Enter in a form
 * without a submit button. Then, and for a button without `submitProps`, the
 * form submits with `fallback`. It is required when the form's `submit` needs
 * arguments. Otherwise leaving it out submits with the form's own defaults.
 *
 * The outcome is in the form's status. A form that joins a pending submission
 * ignores the new arguments.
 *
 * Call this once for each mounted form, because it holds the buttons' arguments.
 */
export function webSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...[options]: WebSubmitOptions<Call>
): WebSubmit<Call> {
  const calls = new WeakMap<object, Call>();
  const otherwise = () => {
    const fallback = options?.fallback;
    // `WebSubmitOptions` lets the fallback out only when `Call` can be empty.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return (fallback === undefined ? [] : [fallback]) as readonly unknown[] as Call;
  };
  return {
    formProps: {
      onSubmit(event) {
        // React also bubbles the submit of a form in a portal, which isn't this one.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const { submitter }: { readonly submitter?: object | null } = event.nativeEvent ?? event;
        void form.submit(...((submitter && calls.get(submitter)) || otherwise()));
      },
    },
    submitProps(...call) {
      const linked = new Set<object>();
      let count = 0;
      return {
        type: "submit",
        ref(element) {
          if (element) {
            calls.set(element, call);
            linked.add(element);
            count++;
          } else if (count > 0 && --count === 0) {
            // Null doesn't say which button lost these props, so wait until all of them have.
            // One may have other props by now.
            for (const button of linked) if (calls.get(button) === call) calls.delete(button);
            linked.clear();
          }
        },
      };
    },
  };
}
