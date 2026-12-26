import { expect, it } from "vitest";
import { field } from "../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { define } from "./define.js";
import { type AnyDefinition, defineForm, type Definition } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import type { HeadlessForm } from "./headless.js";
import { pipe } from "./pipe.js";
import { withEngine } from "./with-engine.js";
import { withFields } from "./with-fields.js";

interface Label extends ConfigOption {
  readonly label: (values: this["~form"]["input"]) => string;
}

/** An engine that notes each submission in `log`. */
const logged = (log: string[], name: string): SubmissionEngine => (hooks) => {
  const inner = createSubmissionEngine(hooks);
  return {
    submit(intent) {
      log.push(name);
      return inner.submit(intent);
    },
    cancel: () => inner.cancel(),
  };
};

/** Mounts as an adapter does. Its own types describe the form. */
function mount<V, Result>(definition: Definition<V, V, undefined, Result>) {
  const instance = definition["~mount"]?.();
  if (!instance) throw new Error("The definition can't mount.");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return { ...instance, form: instance.form as HeadlessForm<V, Awaited<Result>> };
}

it("mounts with the given engine", async () => {
  const sent: string[] = [];
  const search = withEngine(latestWins(createSubmissionEngine))(defineForm)({
    defaultValues: { text: "a" },
    onSubmit: async (values) => {
      sent.push(values.text);
      return values.text;
    },
  });
  const { form, disconnect, connect } = mount(search);
  const first = form.submit();
  form.field("text").setValue("b");
  expect(await form.submit()).toMatchObject({ status: "succeeded", result: "b" });
  expect(await first).toMatchObject({ status: "cancelled" });
  expect(sent).toEqual(["b"]);
  disconnect();
  expect(await form.submit()).toMatchObject({ status: "cancelled" });
  connect();
  expect(await form.submit()).toMatchObject({ status: "succeeded" });
});

const log: string[] = [];
const withLogged = withEngine(logged(log, "custom"));
const withLabel = configOption<Label>("label");

it.each([
  ["first", pipe(defineForm, withLogged, withFields, withLabel)],
  ["between", pipe(defineForm, withFields, withLogged, withLabel)],
  ["last", pipe(defineForm, withFields, withLabel, withLogged)],
])("combines with fields and a custom option, as the %s step", async (_, defineContact) => {
  log.length = 0;
  expect(defineContact.optionNames).toEqual(["fields", "label"]);
  const contact = defineContact({ fields: { name: field("Ada") }, onSubmit: (values) => values.name, label: (values) => values.name });
  expect(contact.resolve().label({ name: "Grace" })).toBe("Grace");
  expect(await mount(contact).form.submit()).toMatchObject({ status: "succeeded", result: "Ada" });
  expect(log).toEqual(["custom"]);
});

it("replaces an earlier engine, also the default one", async () => {
  const seen: string[] = [];
  const config = { defaultValues: { name: "Ada" } };
  await mount(withEngine(logged(seen, "outer"))(withEngine(logged(seen, "inner"))(defineForm))(config)).form.submit();
  await mount(withEngine(logged(seen, "over default"))(define)(config)).form.submit();
  expect(seen).toEqual(["outer", "over default"]);
});

it("leaves the define function it is given as it was", () => {
  withLogged(defineForm);
  const plain: AnyDefinition = defineForm({ defaultValues: { name: "" } });
  expect("~mount" in plain).toBe(false);
});
