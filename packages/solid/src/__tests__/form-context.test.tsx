import { expect, it } from "vitest";
import { createForm, define, field as defineField, fieldset, fieldTiming, type FormOf, FormProvider, type MountableDefinition, pipe, type PropsOf, type ResolveArgs, textProps, useFormContext, withFields, withSubmission, withTimedValidation } from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { Errored } from "./solid.js";

const contact = define({ defaultValues: { name: "Ada" } });
const other = define({ defaultValues: { name: "Eve" } });

function Name() {
  const form = useFormContext(contact);
  return <form.Field name="name">{(field) => <input {...textProps(field)} />}</form.Field>;
}

/** What `component` throws under a provider of `definition`, or without one. */
function thrown(component: () => unknown, definition?: typeof contact): string {
  const Inner = () => {
    component();
    return <p>no error</p>;
  };
  const { host } = mount(() => (
    <Errored fallback={(error) => <p>{String(error())}</p>}>
      {definition ? <FormProvider form={createForm(definition)}><Inner /></FormProvider> : <Inner />}
    </Errored>
  ));
  return host.textContent ?? "";
}

it("gives the form it was given to the components inside", async () => {
  let form: unknown;
  let seen: unknown[] = [];
  const Reader = () => {
    seen = [useFormContext(), useFormContext(contact)];
    return null;
  };
  const { host } = mount(() => {
    const made = createForm(contact);
    form = made;
    return <FormProvider form={made}><Name /><Reader /></FormProvider>;
  });
  expect(seen).toEqual([form, form]);
  expect(seen.every((one) => one === form)).toBe(true);
  typeText(get(host, "input"), "Grace");
  await settle();
  expect(get(host, "input").value).toBe("Grace");
});

it("gives the closest one", () => {
  const names: unknown[] = [];
  const Reader = () => {
    names.push(useFormContext().field("name").get().value);
    return null;
  };
  mount(() => (
    <FormProvider form={createForm(contact)}>
      <Reader />
      <FormProvider form={createForm(other)}><Reader /></FormProvider>
    </FormProvider>
  ));
  expect(names).toEqual(["Ada", "Eve"]);
});

function Reset() {
  const form = useFormContext();
  return <button type="button" onClick={() => form.reset()}>{form.status().status}</button>;
}

function provide<D extends MountableDefinition>(use: (form: FormOf<D>) => void, definition: D, ...props: ResolveArgs<PropsOf<D>>) {
  const form = createForm(definition, ...props);
  use(form);
  return <FormProvider form={form}><Reset /></FormProvider>;
}

it("mounts a definition in a generic function, whose status and reset work without its types", async () => {
  const post = pipe(define, withFields, withTimedValidation(fieldTiming()), withSubmission<{ action: "save" }>())({
    fields: { author: fieldset({ name: defineField("Ada") }) },
    onSubmit: (_values, { intent }) => intent.action,
  });
  let made: FormOf<typeof post> | undefined;
  const { host } = mount(() => provide((form) => { made = form; }, post));
  const button = () => getAs(host, "button", HTMLButtonElement);
  made?.field("author").field("name").setValue("Grace");
  await made?.submit({ action: "save" });
  await settle();
  expect(button().textContent).toBe("succeeded");
  button().click();
  await settle();
  expect([button().textContent, made?.field("author").field("name").get().value]).toEqual(["idle", "Ada"]);
});

it("throws without a provider, and when the closest form has another definition", () => {
  expect(thrown(() => useFormContext())).toContain("needs a FormProvider");
  expect(thrown(() => useFormContext(contact), other)).toContain("another definition");
  expect(thrown(() => useFormContext(contact), contact)).toBe("no error");
});
