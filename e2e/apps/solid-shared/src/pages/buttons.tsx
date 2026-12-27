import { buttonsScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { createForm, createWebSubmit } from "@lunarhue/forms-solid";
import { createSignal } from "solid-js";
import { forms, Probe } from "../parts.js";

const post = forms.define(scenario.definition);
const { labels } = scenario;

export function ButtonsPage() {
  const form = createForm(post);
  const { formProps, submitProps } = createWebSubmit(form, { fallback: "fallback" });
  const [linked, setLinked] = createSignal(true);
  return (
    <>
      <form {...form.formProps} {...formProps}>
        <form.TextField name="title" label={labels.title} />
        <button {...(linked() ? submitProps("publish") : {})}>{labels.publish}</button>
        <button {...submitProps("draft")}>{labels.draft}</button>
      </form>
      <button form={form.id} {...submitProps("review")}>
        {labels.review}
      </button>
      <button type="button" onClick={() => setLinked(!linked())}>
        {labels.toggle}
      </button>
      <Probe store={form.store} />
    </>
  );
}
