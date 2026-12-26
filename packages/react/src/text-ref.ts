import { useCallback } from "react";

/** What a text input needs of a field handle whose value is a string, or missing. */
interface TextHandle {
  readonly key: string;
  readonly get: () => { readonly value: string | null | undefined };
  readonly "~initial"?: TextHandle["get"];
  readonly setValue: (value: string) => void;
}

/**
 * Returns a ref for a controlled `<input>` that keeps the text the user typed
 * into the server's HTML before React hydrated it. React reports no change
 * for that text, so without this the next render of the input erases it.
 *
 * ```tsx
 * const name = form.field("name");
 * const { value } = useFieldState(name);
 * return <input ref={useTextRef(name)} value={value} onChange={(event) => name.setValue(event.target.value)} />;
 * ```
 *
 * The text is written to the field as a user edit, and the element is left
 * alone, so its focus and selection stay. If the field's value changed before
 * the input hydrated, that value wins and the typed text is dropped. Text that
 * the browser restored on a reload counts as typed.
 */
export function useTextRef(handle: TextHandle): (element: HTMLInputElement | null) => void {
  return useCallback(
    (element) => {
      if (element === null || handle.get().value !== (handle["~initial"] ?? handle.get)().value) return;
      // React sets `defaultValue` to what it rendered. A copy shows that as this
      // type of input does, since an email input, say, trims what it is given.
      const rendered = Object.assign(element.cloneNode(), { value: element.defaultValue });
      if (element.value !== rendered.value) handle.setValue(element.value);
    },
    [handle],
  );
}
