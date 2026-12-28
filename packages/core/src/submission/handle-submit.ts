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

/** The `onSubmit` of a `<form>` element. */
export type WebSubmitHandler = (event: WebSubmitEvent) => void;

/**
 * Makes the `onSubmit` of a `<form>` element. It prevents the native submit and
 * submits the form with the arguments given here, which are what its `submit` takes.
 *
 * ```tsx
 * <form onSubmit={handleSubmit(form)}>
 * <form onSubmit={handleSubmit(form, { action: "publish" })}>
 * ```
 *
 * It holds no state, so a render can call it again. Every button submits with the
 * same arguments. For buttons with their own, use `useWebSubmit` in React,
 * `createWebSubmit` in Solid, or `webSubmit`.
 */
export function handleSubmit<Call extends readonly [unknown?]>(
  form: SubmitTarget<Call>,
  ...call: NoInfer<Call>
): WebSubmitHandler {
  return (event) => {
    // React also bubbles the submit of a form in a portal, which isn't this one.
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    void form.submit(...call);
  };
}
