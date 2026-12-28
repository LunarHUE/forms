// What the framework adapters are built with. It isn't for apps, and it can change in any release.
export { type CheckUI, makeWithUI, type UIBuilder } from "./define/ui.js";

interface TextControl {
  value: string;
  matches(selector: string): boolean;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
  readonly selectionDirection: "forward" | "backward" | "none" | null;
  setSelectionRange(start: number, end: number, direction?: "forward" | "backward" | "none"): void;
}

type TextTarget = { readonly value: string };

function isControl(target: TextTarget): target is TextControl {
  return "setSelectionRange" in target && "matches" in target;
}

/** Apply one edit, even when the mask restores the previous value and the store won't notify. */
export function applyMask(element: TextTarget, handleInput: (text: string) => string): void {
  // Custom components can pass a plain, read-only event target.
  if (!isControl(element)) {
    handleInput(element.value);
    return;
  }
  // A synchronous subscriber can replace the value and move the caret during handleInput.
  const { value, selectionStart: start, selectionEnd: end, selectionDirection } = element;
  const next = handleInput(value);
  if (next === value) return;
  if (element.value !== next) element.value = next;
  // Setting a selection can steal focus during autofill or hydration.
  if (start === null || end === null || !element.matches(":focus")) return;

  // A separator can move across the caret (129|-3 becomes 12-9|3).
  // If the suffix changed, follow the typed prefix past inserted characters.
  const offset = (at: number) => {
    if (next.endsWith(value.slice(at))) return next.length - value.length + at;
    let pos = 0;
    for (const char of value.slice(0, at)) {
      const index = next.indexOf(char, pos);
      if (index < 0) return at;
      pos = index + char.length;
    }
    return pos;
  };
  const from = offset(start);
  element.setSelectionRange(from, start === end ? from : offset(end), selectionDirection ?? undefined);
}
