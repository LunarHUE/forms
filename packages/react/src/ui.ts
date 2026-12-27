import type { FormUI } from "@lunarhue/forms-core";
import { makeWithUI } from "@lunarhue/forms-core/adapter";
import { type ComponentType, createElement } from "react";
import type { FieldSource } from "./field.js";
import { problem } from "./problem.js";

type AnyComponent = ComponentType<Record<string, unknown>>;

interface BoundFieldProps {
  readonly name?: string | undefined;
  readonly field?: FieldSource | undefined;
}

interface FormWithField {
  readonly Field: ComponentType<BoundFieldProps & { readonly children: (view: object) => unknown }>;
}

/** Puts each component of `ui` on the form, bound to it. */
function bindUI(target: object, { fields = {}, components = {} }: FormUI): void {
  // `useForm` adds `Field` first.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const form = target as FormWithField;
  const add = (name: string, component: unknown) => {
    // Otherwise a component called `reset`, say, would replace the form's own.
    if (name in form) throw new Error(`${problem("ui:name")} (${name})`);
    Object.assign(form, { [name]: component });
  };
  // The definition's types checked what each component takes.
  /* oxlint-disable typescript/no-unsafe-type-assertion */
  for (const [name, Component] of Object.entries(fields as Readonly<Record<string, AnyComponent>>)) {
    add(name, ({ name: key, field, ...own }: BoundFieldProps) => {
      const children = (view: object) => createElement(Component, { ...own, field: view });
      const props = { name: key, field, children };
      return createElement(form.Field, props);
    });
  }
  for (const [name, Component] of Object.entries(components as Readonly<Record<string, AnyComponent>>)) {
    add(name, (props: object) => createElement(Component, { ...props, form }));
  }
  /* oxlint-enable typescript/no-unsafe-type-assertion */
}

/**
 * The step that gives forms components of your own. `useForm` puts each one on
 * the form under its name. One in `fields` takes a field's view as `field`, and
 * its caller passes `name` or a handle. One in `components` gets the `form`.
 *
 * ```tsx
 * const ui = createFormUI({ fields: { TextField }, components: { SaveButton } });
 * const contact = pipe(define, withFields, withUI(ui))({ fields: { email: field("") } });
 * // In a component, with `const form = useForm(contact)`:
 * <form.TextField name="email" label="Email" />
 * <form.SaveButton />
 * ```
 *
 * Declare the components outside a render. It takes a define function or a
 * finished definition, and a form's config can add its own under `ui`.
 */
export const withUI = /* @__PURE__ */ makeWithUI(bindUI);
