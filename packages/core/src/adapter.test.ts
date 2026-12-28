import { expect, it, vi } from "vitest";
import { applyMask } from "./adapter.js";

function control(value: string, start: number | null, end = start) {
  return {
    value,
    matches: () => true,
    selectionStart: start,
    selectionEnd: end,
    selectionDirection: "backward" as const,
    setSelectionRange: vi.fn<(start: number, end: number, direction?: string) => void>(),
  };
}

it("accepts read-only targets and leaves unfocused controls unfocused", () => {
  const format = vi.fn<(value: string) => string>((value) => value.toUpperCase());
  applyMask(Object.freeze({ value: "ab" }), format);
  expect(format).toHaveBeenCalledWith("ab");
  const input = control("ab", 2);
  input.matches = () => false;
  applyMask(input, format);
  expect(input.value).toBe("AB");
  expect(input.setSelectionRange).not.toHaveBeenCalled();
});

it("follows an inserted digit when the separator moves past it", () => {
  const input = control("129-3", 3);
  applyMask(input, () => "12-93");
  expect(input.setSelectionRange).toHaveBeenCalledWith(4, 4, "backward");
});

it("preserves the selected suffix when a synchronous write moves the caret", () => {
  const input = control("1,234", 3, 5);
  applyMask(input, (value) => {
    input.selectionStart = input.selectionEnd = 4;
    return value.replace(",", "");
  });
  expect(input.value).toBe("1234");
  expect(input.setSelectionRange).toHaveBeenCalledWith(2, 4, "backward");
});

it("restores the control even if the formatted text already matches the store", () => {
  const input = control("12x34", 3);
  applyMask(input, () => "1234");
  expect(input.value).toBe("1234");
  expect(input.setSelectionRange).toHaveBeenCalledWith(2, 2, "backward");
});

it("leaves unchanged text alone and skips selection on controls without a caret", () => {
  const input = control("12.", 3);
  applyMask(input, (text) => text);
  expect(input.setSelectionRange).not.toHaveBeenCalled();
  const email = control("A@B.C", null);
  applyMask(email, (text) => text.toLowerCase());
  expect(email.value).toBe("a@b.c");
  expect(email.setSelectionRange).not.toHaveBeenCalled();
});
