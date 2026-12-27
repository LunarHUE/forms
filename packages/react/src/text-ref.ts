import { applyMask } from "@lunarhue/forms-core/adapter";
import { useBeforeHydration } from "#lunarhue/react";
import { useCallback } from "react";
import { hydrating } from "./hydrating.js";

/** What a text control needs of a field handle whose value is a string, or missing. */
export interface TextHandle {
  readonly key: string;
  readonly get: () => { readonly value: string | null | undefined };
  readonly "~initial"?: TextHandle["get"];
  readonly setValue: (value: string) => void;
}

/** The handle of a text field that may have a `mask`. */
export interface MaskedHandle extends TextHandle {
  readonly handleInput?: (text: string) => string;
}

/** A ref for a text control. */
export type TextRef = (element: HTMLInputElement | HTMLTextAreaElement | null) => void;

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

type TextElement = HTMLInputElement | HTMLTextAreaElement;

/** Passes `write` the element if it got text before React hydrated it and the field still has its first value. */
function keepTyped(handle: TextHandle, element: TextElement | null, write: (element: TextElement) => void): void {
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
  if (element.value !== rendered.value) write(element);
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
export function useTextRef(handle: TextHandle): TextRef {
  useBeforeHydration(noteTextareas);
  return useCallback((element) => keepTyped(handle, element, ({ value }) => handle.setValue(value)), [handle]);
}

/** The ref of each handle that `textProps` got. */
const refs = new WeakMap<TextHandle, TextRef>();

/**
 * `useTextRef` for `textProps`, which isn't a hook. A handle always gets the
 * same ref, since React calls a new one on each render. While the field still
 * has to hydrate, each render notes the textareas, as a Suspense boundary
 * inside it may hydrate long after the first.
 */
export function fieldTextRef(handle: MaskedHandle): TextRef {
  if (hydrating.has(handle)) noteTextareas();
  let ref = refs.get(handle);
  if (!ref) {
    ref = (element) => {
      hydrating.delete(handle);
      keepTyped(handle, element, (control) => {
        if (handle.handleInput) applyMask(control, handle.handleInput);
        else handle.setValue(control.value);
      });
    };
    refs.set(handle, ref);
  }
  return ref;
}
