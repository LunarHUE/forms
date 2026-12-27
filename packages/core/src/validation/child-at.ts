import { own } from "../internal/equality.js";
import type { FieldsetPath } from "./fieldset.js";

/** A row index selects the row definition. Other segments select a named field. */
export function childAt(node: unknown, segment: FieldsetPath[number]): unknown {
  if (typeof node !== "object" || node === null) return undefined;
  return own(node, "~each") === true ? own(node, "row") : own(node, String(segment));
}
