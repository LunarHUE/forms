import type { MaskMembers } from "@lunarhue/forms-core";
import { applyMask } from "@lunarhue/forms-core/adapter";
import { disposal, isHydrating, isServer } from "#solid";
import { getOwner } from "solid-js";

/** What a text control needs of a field handle whose value is a string, or missing. */
interface TextHandle extends Pick<MaskMembers, "handleInput"> {
  readonly key: string;
  readonly get: () => { readonly value: string | null | undefined };
  readonly "~initial"?: TextHandle["get"];
  readonly setValue: (value: string) => void;
}

/**
 * Returns a ref for an `<input>` or `<textarea>` that keeps the text the user
 * typed into the server's HTML before Solid hydrated it. Solid doesn't write
 * `value` while it hydrates, so without this the control shows text that the
 * form doesn't have. Call it in the body of the component that renders it.
 *
 * ```tsx
 * const name = form.field("name");
 * const state = createFieldState(name);
 * const ref = createTextRef(name);
 * return <input ref={ref} value={state().value} onInput={(event) => name.setValue(event.currentTarget.value)} />;
 * ```
 *
 * The text is written to the field as a user edit once the hydration pass is
 * over, and the element is left alone, so its focus and selection stay. If the
 * field's value changed before that, that value wins and the typed text is
 * dropped. Text that the browser restored on a reload counts as typed.
 * A field with a `mask` gets the typed text formatted, and so does the element.
 *
 * Solid 1 renders a textarea empty on the server and leaves it so when it
 * hydrates. This ref also puts the field's text in it.
 */
export function createTextRef(handle: TextHandle): (element: HTMLInputElement | HTMLTextAreaElement) => void {
  const owner = getOwner();
  if (isServer || owner === null || !isHydrating()) return () => {};
  const disposed = disposal(owner);
  return (element) => {
    // `defaultValue` is the server's text. A copy shows it as this type of
    // control does, since an email input, say, trims what it is given.
    const served = Object.assign(element.cloneNode(), { value: element.defaultValue }).value;
    const { value: typed, selectionStart, selectionEnd, selectionDirection } = element;
    // An edit now would change what the rest of the page hydrates with.
    queueMicrotask(() => {
      if (disposed() || handle.get().value !== (handle["~initial"] ?? handle.get)().value) return;
      if (typed !== served) {
        // Solid 2 writes the field's text when, say, the row moves in the task that hydrates it.
        if (element.value !== typed) {
          element.value = typed;
          // Email and number inputs have no selection. Some browsers focus a control when its selection is set.
          if (selectionStart !== null && document.activeElement === element) {
            element.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
          }
        }
        const { handleInput } = handle;
        if (!handleInput) handle.setValue(typed);
        else applyMask(element, handleInput);
        return;
      }
      // Solid 1's server puts a textarea's text in a `value` attribute, which no browser shows.
      const hidden = element.tagName === "TEXTAREA" ? element.getAttribute("value") : null;
      if (hidden !== null) element.value = hidden;
    });
  };
}
