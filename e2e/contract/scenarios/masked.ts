import { scenario } from "../scenario.js";

const labels = { amount: "Amount" };

/** A text field with a `mask`, bound to a native input with `textProps`. */
export const maskedScenario = {
  ...scenario("masked", "Masked amount", { values: { [labels.amount]: "" } }),
  labels,
  buttons: { set: "Set to 8,250", reset: "Reset", save: "Save" },
  /** What the set button writes to the field. Either part of the mask would change it, but `setValue` bypasses both. */
  setTo: "8,250",
  mask: {
    /** Shows a decimal comma as a point. */
    input: (text: string): string => text.replaceAll(",", "."),
    /** Writes a number in its shortest form, and clears text that isn't one, such as a lone minus. */
    blur: (text: string): string => {
      const amount = Number(text);
      return text.trim() === "" || Number.isNaN(amount) ? "" : String(amount);
    },
  },
};
