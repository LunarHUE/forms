import { buttonsScenario as scenario } from "@lunarhue/forms-e2e/contract";
import { useForm, useWebSubmit } from "@lunarhue/forms-react";
import { useState } from "react";
import { forms, Probe, serverId } from "../parts.js";

const post = forms.define(scenario.definition);
const { labels } = scenario;

export function ButtonsPage() {
  const form = useForm(post, serverId(scenario.id));
  const { formProps, submitProps } = useWebSubmit(form, { fallback: "fallback" });
  const [linked, setLinked] = useState(true);
  return (
    <>
      <form {...form.formProps} {...formProps}>
        <form.TextField name="title" label={labels.title} />
        <button {...(linked ? submitProps("publish") : {})}>{labels.publish}</button>
        <button {...submitProps("draft")}>{labels.draft}</button>
      </form>
      <button form={form.id} {...submitProps("review")}>
        {labels.review}
      </button>
      <button type="button" onClick={() => setLinked(!linked)}>
        {labels.toggle}
      </button>
      <Probe store={form.store} />
    </>
  );
}
