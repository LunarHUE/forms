import { expect, it } from "vitest";
import { createForm, define, FormProvider, textProps, useFormContext } from "../index.js";
import { get, mount, settle, typeText } from "./dom.js";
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

it("throws without a provider, and when the closest form has another definition", () => {
  expect(thrown(() => useFormContext())).toContain("needs a FormProvider");
  expect(thrown(() => useFormContext(contact), other)).toContain("another definition");
  expect(thrown(() => useFormContext(contact), contact)).toBe("no error");
});
