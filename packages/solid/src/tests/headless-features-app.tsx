import { defineForm } from "../../../core/src/define/definition.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { connection, type Connection } from "../../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../../core/src/features/feature.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { createHeadlessForm, createSource } from "./headless-form.js";
import { version } from "./solid.js";

// A form with a resource, for the server rendering and hydration tests of
// headless-form.ts.

const greeter = feature({
  name: "greeter",
  requires: ["connection"],
  setup({ form, onCleanup }: FeatureContext<{ connection: Connection }>, log: string[], greet: () => void) {
    log.push("setup");
    onCleanup(() => void log.push("cleanup"));
    onCleanup(form.connection.add(() => {
      log.push("start");
      greet();
      return () => void log.push("stop");
    }));
  },
});

const definition = defineForm({ defaultValues: { name: "Ada" } });

/** Logs what its resource does. The resource writes "Grace" as soon as it starts. */
export function GreetingApp(props: { readonly log: string[] }) {
  const { log } = props;
  const form = createHeadlessForm({
    definition,
    engine: createSubmissionEngine,
    features: (plan, given) => pipe(plan, connection(), greeter(log, () => { given.field("name").setValue("Grace"); })),
  });
  const name = createSource(form.field("name"));
  // Its hydration key counts what the form took, so both sides must take the same.
  return <output>{name().value}</output>;
}

/** What the server renders for `GreetingApp`. The server test checks it, and the hydration test hydrates it. */
export const greetingHtml = {
  "2": '<output _hk=1>Ada</output>',
  "1.9": '<output data-hk="00">Ada</output>',
  "1.8": '<output data-hk="0-0">Ada</output>',
}[version];
