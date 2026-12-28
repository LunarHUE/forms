import { makeWithUI } from "@lunarhue/forms-core/adapter";
import { merge, omit } from "#solid";
import { type Component, createComponent } from "solid-js";
import type { createField, FieldProps } from "./field.js";
import { misuse } from "./misuse.js";

type AnyProps = Record<string, unknown>;

/** The components in one part of a UI. Core's types leave them open, since they are each adapter's own. */
const entries = (components: Readonly<Record<string, unknown>> = {}) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  Object.entries(components) as [string, Component<AnyProps>][];

/**
 * Adds components to the forms of a definition, or of a define function. Each
 * of `components` gets the `form` it is on. Each of `fields` gets a `field`, as
 * the child of `form.Field` does, and is rendered with the `name` or the `field` handle instead.
 *
 * ```tsx
 * const defineApp = pipe(define, withFields, withUI({ fields: { TextField }, components: { SubmitButton } }));
 * // With `const form = createForm(defineApp({ … }))`:
 * <form.TextField name="email" label="Email" />
 * <form.SubmitButton>Save</form.SubmitButton>
 * ```
 *
 * The components are attached when a form is made, so they stay the same for its life.
 */
export const withUI = /* @__PURE__ */ makeWithUI((form, ui) => {
  // `createForm` calls this with the form it adapted.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const { Field } = form as { readonly Field: ReturnType<typeof createField> };
  const attach = (name: string, component: (props: AnyProps) => unknown) => {
    if (name in form) throw misuse(`A form already has "${name}", so withUI can't add it.`);
    Object.assign(form, { [name]: component });
  };
  for (const [name, component] of entries(ui.fields)) {
    attach(name, (props) =>
      createComponent(Field, {
        // The bound component's type has these two.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        get name() { return props["name"] as FieldProps["name"]; },
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        get field() { return props["field"] as FieldProps["field"]; },
        children: (field) => createComponent(component, merge(omit(props, "name"), { field })),
      }),
    );
  }
  for (const [name, component] of entries(ui.components)) {
    attach(name, (props) => createComponent(component, merge(props, { form })));
  }
});
