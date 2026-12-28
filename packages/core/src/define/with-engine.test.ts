import { expect, it } from "vitest";
import { field } from "../fields/field.js";
import { createSubmissionEngine, type SubmissionEngine } from "../submission/engine.js";
import { latestWins } from "../submission/latest-wins.js";
import { define, type Define } from "./define.js";
import type { Definition } from "./definition.js";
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
  const search = withEngine(latestWins(createSubmissionEngine))({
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
const withLabel = configOption<Label>("label");

it.each([
  ["before", (own: Define) => pipe(own, withLabel, withFields)],
  ["after", (own: Define) => pipe(own, withFields, withLabel)],
])("starts a pipe with a custom option %s fields", async (_, compose) => {
  log.length = 0;
  const defineContact = compose(withEngine(logged(log, "custom")));
  const contact = defineContact({ fields: { name: field("Ada") }, onSubmit: (values) => values.name, label: (values) => values.name });
  expect(contact.resolve().label({ name: "Grace" })).toBe("Grace");
  expect(await mount(contact).form.submit()).toMatchObject({ status: "succeeded", result: "Ada" });
  expect(log).toEqual(["custom"]);
});

it("keeps the engines of two define functions apart", async () => {
  const seen: string[] = [];
  const config = { defaultValues: { name: "Ada" } };
  const first = withEngine(logged(seen, "first"));
  const second = withEngine(logged(seen, "second"));
  await mount(first(config)).form.submit();
  await mount(second(config)).form.submit();
  await mount(define(config)).form.submit();
  expect(seen).toEqual(["first", "second"]);
});
