import { useBeforeHydration } from "#lunarhue/react";
import { useCallback } from "react";

/** What a text control needs of a field handle whose value is a string, or missing. */
interface TextHandle {
  readonly key: string;
  readonly get: () => { readonly value: string | null | undefined };
  readonly "~initial"?: TextHandle["get"];
  readonly setValue: (value: string) => void;
}

/** What a textarea held before React hydrated it. */
type Typed = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "selectionDirection">;

const typed = new WeakMap<Element, Typed>();

/**
 * Notes the text of each textarea that React hasn't hydrated yet. React writes
 * the server's text over a textarea as it hydrates it, before any ref or
 * effect runs, so this has to run while the component first renders. React
 * puts a `value` property of its own on every control it hydrated or made.
 */
function noteTextareas(): void {
  if (typeof document === "undefined") return;
  for (const element of document.querySelectorAll("textarea")) {
    if (Object.prototype.hasOwnProperty.call(element, "value")) continue;
    const { value, selectionStart, selectionEnd, selectionDirection } = element;
    typed.set(element, { value, selectionStart, selectionEnd, selectionDirection });
  }
}

/**
 * Returns a ref for a controlled `<input>` or `<textarea>` that keeps the text
 * the user typed into the server's HTML before React hydrated it. React
 * reports no change for that text and erases it, a textarea's at once and an
 * input's with its next render.
 *
 * ```tsx
 * const name = form.field("name");
 * const { value } = useFieldState(name);
 * return <input ref={useTextRef(name)} value={value} onChange={(event) => name.setValue(event.target.value)} />;
 * ```
 *
 * The text is written to the field as a user edit, and the focus and selection
 * stay. If the field's value changed before the control hydrated, that value
 * wins and the typed text is dropped. Text that the browser restored on a
 * reload counts as typed.
 */
export function useTextRef(handle: TextHandle): (element: HTMLInputElement | HTMLTextAreaElement | null) => void {
  useBeforeHydration(noteTextareas);
  return useCallback(
    (element) => {
      if (element === null) return;
      const before = typed.get(element);
      typed.delete(element);
      if (handle.get().value !== (handle["~initial"] ?? handle.get)().value) return;
      // React sets `defaultValue` to what it rendered. A copy shows that as this
      // type of control does, since an email input, say, trims what it is given.
      const rendered = Object.assign(element.cloneNode(), { value: element.defaultValue });
      if (before && element.value === rendered.value && before.value !== rendered.value) {
        element.value = before.value;
        // Some browsers focus a control when its selection is set.
        if (document.activeElement === element) {
          element.setSelectionRange(before.selectionStart, before.selectionEnd, before.selectionDirection);
        }
      }
      if (element.value !== rendered.value) handle.setValue(element.value);
    },
    [handle],
  );
}
