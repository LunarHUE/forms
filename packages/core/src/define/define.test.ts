import { expect, it } from "vitest";
import { define, type HeadlessForm } from "../index.js";

/** What an adapter does with a definition. Its own types describe the form. */
function mount(name: string) {
  const contact = define((props: { name: string }) => ({
    defaultValues: { name: props.name },
    onSubmit: (values) => values.name,
  }));
  const instance = contact["~mount"]?.({ name });
  if (!instance) throw new Error("The definition can't mount.");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return { ...instance, form: instance.form as HeadlessForm<{ name: string }, string> };
}

it("cancels and refuses submissions while disconnected, and keeps the state", async () => {
  const { form, connect, disconnect } = mount("Ada");
  form.field("name").setValue("Grace");
  const late: ReturnType<typeof form.submit>[] = [];
  form.status.subscribe(() => {
    if (form.status.get().status === "idle") late.push(form.submit());
  });
  const pending = form.submit();
  disconnect();
  expect(await pending).toMatchObject({ status: "cancelled" });
  expect(await Promise.all(late)).toMatchObject([{ status: "cancelled" }]);
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  connect();
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "Grace" });
});

it("refuses submissions for good once disposed", async () => {
  const { form, connect, dispose } = mount("Ada");
  const pending = form.submit();
  dispose();
  expect(await pending).toMatchObject({ status: "cancelled" });
  connect();
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
});
