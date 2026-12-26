/// <reference lib="dom" />
// The uncontrolled submit that the plain, React and Solid search forms share.
// The browser holds the values, so there is no form state.

/**
 * Keeps the page from navigating and hands `save` the form's data, with the
 * clicked button's name and value. Runs after the browser's own validation.
 */
export function submitData(event: SubmitEvent, save: (data: FormData) => void): void {
  event.preventDefault();
  // Not `currentTarget`: React listens on its root, not on the form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  save(new FormData(event.target as HTMLFormElement, event.submitter));
}
