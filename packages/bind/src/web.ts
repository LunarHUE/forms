/** The part of a 0.3 form this needs. Structural, because core doesn't export those forms yet. */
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

/** Props for one submit button. */
export interface WebSubmitProps {
  readonly type: "submit";
  /** Links the button to its arguments. Without a framework, call it with the element. */
  readonly ref: (element: HTMLButtonElement | HTMLInputElement | null) => void;
}

/** What to submit with when no button made with `submitProps` was used. */
export type WebSubmitOptions<Call extends readonly [unknown?]> = [] extends Call
  ? [options?: { readonly fallback?: Call[0] }]
  : [options: { readonly fallback: Call[0] }];

export interface WebSubmit<Call extends readonly [unknown?]> {
  readonly formProps: WebFormProps;
  /** Takes what the form's `submit` takes. The form gets the same objects, not copies. */
  readonly submitProps: (...call: Call) => WebSubmitProps;
}

/**
 * Connects one mounted form to a `<form>` element and its typed submit buttons.
 *
 * ```tsx
 * const { formProps, submitProps } = webSubmit(form);
 * <form {...formProps}>
 *   <button {...submitProps({ action: "draft" })}>Save</button>
 *   <button {...submitProps({ action: "publish" })}>Publish</button>
 * </form>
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
 * The outcome is in the form's `status`. The default engine
 * joins a pending submission and ignores the new arguments.
 *
 * Call this once for each mounted form, not on every render, because it holds
 * the buttons' arguments. `submitProps` can be called on every render.
 *
 * Solid doesn't tell a ref when a button stays on the page without these props,
 * so that button keeps its last arguments. Pass it other ones, or replace it.
 */
export function webSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...[options]: WebSubmitOptions<Call>
): WebSubmit<Call> {
  const calls = new WeakMap<object, Call>();
  const fallback = options?.fallback;
  // `WebSubmitOptions` lets the fallback out only when `Call` can be empty.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const otherwise = (fallback === undefined ? [] : [fallback]) as readonly unknown[] as Call;
  return {
    formProps: {
      onSubmit(event) {
        // React also bubbles the submit of a form in a portal, which isn't this one.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const { submitter }: { readonly submitter?: object | null } = event.nativeEvent ?? event;
        void form.submit(...((submitter && calls.get(submitter)) || otherwise));
      },
    },
    submitProps(...call) {
      let linked: object | null = null;
      return {
        type: "submit",
        ref(element) {
          if (element) calls.set(element, call);
          // React's button may stay on the page without these props.
          else if (linked) calls.delete(linked);
          linked = element;
        },
      };
    },
  };
}
