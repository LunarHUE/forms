import { connection, type Connection } from "../features/connection.js";
import type { CheckName, FeatureError } from "../features/feature.js";
import { addFeature } from "../features/plan.js";
import { type CheckFeature, type FeaturedDefinition, type FormFrom, type MountableDefinition, withFeature as extend } from "./with-feature.js";

/**
 * Adds an API to each mounted form. Setup runs during render, including on the server.
 * Start subscriptions in onConnect and return their cleanup so they can restart after a disconnect.
 *
 * ```ts
 * const draft = withFeature(note, "clearTitle", (form) => () => form.field("title").setValue(""));
 * ```
 */
export function withFeature<D extends MountableDefinition, const Name extends string, Api>(
  definition: D,
  name: Name & CheckName<Name> & CheckFeature<Name, D> & (Name extends "connection" | "journal" ? FeatureError<"Reserved feature name."> : unknown),
  setup: (form: FormFrom<D>, onConnect: Connection["add"]) => Api,
): FeaturedDefinition<D, { readonly [K in Name]: Api }> {
  if (name === "journal" || name === "connection") throw new Error(`Feature name "${name}" is reserved.`);
  return extend(definition, () => ({
    install(plan) {
      const connected = plan.features.some((step) => step.name === "connection") ? plan : connection()(plan);
      return addFeature(connected, {
        name,
        requires: ["connection"],
        setup(instance) {
          // Earlier steps have installed their APIs and the connection above.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          const form = instance as FormFrom<D> & { readonly connection: Connection };
          return setup(form, form.connection.add);
        },
      });
    },
  }));
}
