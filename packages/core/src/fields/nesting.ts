import type { Fieldset } from "./fieldset.js";
import type { FieldScope, FormAround, RootField } from "./scoped-handle.js";

/** Makes the handles inside groups. `fieldset()` puts it on the group, so a form without groups never imports the code. */
export interface Nesting {
  /** What the handle of the group `node` has besides a plain one's members. */
  readonly members: (this: void, node: object, scope: FieldScope, form: FormAround) => { readonly field: (key: string) => object };
  /** Returns the form's `field`, whose handles of the groups in `fields` have a `field` of their own. Call it as soon as the form is made. */
  readonly fields: (this: void, fields: Fieldset, form: FormAround & { readonly field: (key: string) => RootField }) => (key: string) => RootField;
}

// Registered, so that a group made by the CommonJS build works in a form of the ES module one.
export const nestingKey: unique symbol = /* @__PURE__ */ Symbol.for("@lunarhue/forms-core/fieldset");

interface NestedNode {
  readonly [nestingKey]: Nesting;
}

/** True for a group that `fieldset()` made. False for a field and for a plain object. */
export const isNested = (node: unknown): node is NestedNode => typeof node === "object" && node !== null && nestingKey in node;

/** The nesting of a group that `fieldset()` made, or undefined. */
export const nestingOf = (node: unknown): Nesting | undefined => (isNested(node) ? node[nestingKey] : undefined);

/** A copy of `node` with `nesting`, if there is any. `Object.keys` leaves the symbol out and a spread keeps it. */
export const nest = <N extends object>(node: N, nesting: Nesting | undefined): N => (nesting ? { ...node, [nestingKey]: nesting } : node);
