import { scenario } from "../scenario.js";

const defaultValues = { name: "Ada", email: "ada@example.com" };

const labels = { name: "Name", email: "Email" };

/** A form from the standalone `define`, with each input bound by hand through the field state and text ref helpers. */
export const standaloneScenario = {
  ...scenario("standalone", "Standalone form", {
    values: { [labels.name]: defaultValues.name, [labels.email]: defaultValues.email },
  }),
  labels,
  /** Test id of the text that shows a field's value as the field state helper has it. */
  shown: (name: string): string => `shown-${name}`,
  definition: { defaultValues },
};
