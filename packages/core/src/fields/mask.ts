import type { Field, FieldError, FieldInput } from "./field.js";

/** Formats the text of a field as the user edits it. The field holds the formatted text, and its checks and schema get that. */
export interface Mask {
  /** Gets the whole text after each input. */
  readonly input: (this: void, text: string) => string;
  /** Gets the field's text when the user leaves the control. */
  readonly blur?: ((this: void, text: string) => string) | undefined;
}

/** What a mask adds to the handle of its field. */
export interface MaskMembers {
  /** Only with a mask: writes the formatted `text` with `setValue`, and returns it. Text controls call it for what the user typed. */
  handleInput?(this: void, text: string): string;
  /** Only with a mask that has `blur`: formats the current text. Call it before `handleBlur` or `setTouched`. */
  formatBlur?(this: void): void;
}

/** `unknown` unless the field holds only some texts, such as `"a" | "b"`, which a mask could break. */
type AnyText<F extends Field<string>> = string extends FieldInput<F> ? unknown : FieldError<"A mask needs a field that takes any string.">;

/** The handle that a mask adds its members to. */
export interface TextHandle extends MaskMembers {
  readonly get: (this: void) => { readonly value: unknown };
  readonly setValue: (this: void, value: string) => void;
}

/**
 * Makes the step that formats what the user types in a text field. Give it one
 * function for input, or an object that also has one for blur. `withFields`
 * connects it at any depth, in groups and in rows too.
 *
 * `setValue`, `reset` and the starting values bypass it. The formatted text is
 * the field's only value, so a schema after the default still decides the output.
 *
 * ```ts
 * const decimal = { input: (text: string) => text.replaceAll(",", "."), blur: (text: string) => text.replace(/\.$/, "") };
 * const price = defineForm({ fields: { amount: field("", numericSchema, mask(decimal)) } });
 * // A custom control:
 * const amount = form.field("amount");
 * element.value = amount.handleInput?.(element.value) ?? element.value;
 * ```
 */
export function mask(format: Mask | Mask["input"]): <F extends Field<string>>(field: F & AnyText<F>) => F {
  const { input, blur }: Mask = typeof format === "function" ? { input: format } : format;
  // On the field, so that a form without a mask doesn't ship it.
  const bind = (handle: TextHandle) => {
    const { get, setValue } = handle;
    handle.handleInput = (text) => {
      const next = input(text);
      setValue(next);
      return next;
    };
    if (blur) {
      handle.formatBlur = () => {
        const { value } = get();
        // A store or a default may leave a text field without text.
        if (typeof value !== "string") return;
        const next = blur(value);
        // Leaving a field that needs no change isn't an edit.
        if (next !== value) setValue(next);
      };
    }
  };
  return (target) => ({ ...target, "~mask": bind });
}
