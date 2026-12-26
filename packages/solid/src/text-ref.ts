import { disposal, isHydrating, isServer } from "#solid";
import { getOwner } from "solid-js";

/** What a text input needs of a field handle whose value is a string, or missing. */
interface TextHandle {
  readonly key: string;
  readonly get: () => { readonly value: string | null | undefined };
  readonly "~initial"?: TextHandle["get"];
  readonly setValue: (value: string) => void;
}

/**
 * Returns a ref for an `<input>` that keeps the text the user typed into the
 * server's HTML before Solid hydrated it. Solid doesn't write `value` while it
 * hydrates, so without this the input shows text that the form doesn't have.
 * Call it in the body of the component that renders the input.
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
 */
export function createTextRef(handle: TextHandle): (element: HTMLInputElement) => void {
  const owner = getOwner();
  if (isServer || owner === null || !isHydrating()) return () => {};
  const disposed = disposal(owner);
  return (element) => {
    // An edit now would change what the rest of the page hydrates with.
    queueMicrotask(() => {
      if (disposed() || handle.get().value !== (handle["~initial"] ?? handle.get)().value) return;
      // `defaultValue` is the server's text. A copy shows it as this type of
      // input does, since an email input, say, trims what it is given.
      const served = Object.assign(element.cloneNode(), { value: element.defaultValue });
      if (element.value !== served.value) handle.setValue(element.value);
    });
  };
}
