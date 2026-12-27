import { connection, type Connection } from "../features/connection.js";
import type { CheckName, FeatureError } from "../features/feature.js";
import { addFeature } from "../features/plan.js";
import { misuse } from "../misuse.js";
import { type CheckFeature, type FeaturedDefinition, type FormFrom, type MountableDefinition, withFeature as extend } from "./with-feature.js";

/** `unknown` when a custom feature can have `Name`. */
type CheckCustomName<Name extends string> = CheckName<Name> &
  (Name extends "connection" | "journal" ? FeatureError<"Reserved feature name."> : unknown);

/** `unknown` when the forms of `D` have what a step's setup takes. */
type CheckForm<D extends MountableDefinition, Needed> = [FormFrom<D>] extends [Needed]
  ? unknown
  : FeatureError<"The setup takes another form than the definition makes.">;

/** The step that `withFeature` returns without a definition. */
export type CustomFeatureStep<Name extends string, Needed extends object, Api> = <D extends MountableDefinition>(
  definition: D & CheckFeature<Name, D> & CheckForm<D, Needed>,
) => FeaturedDefinition<D, { readonly [K in Name]: Api }>;

/**
 * Adds an API to each mounted form. Setup runs during render, including on the server.
 * Start subscriptions in onConnect and return their cleanup so they can restart after a disconnect.
 *
 * ```ts
 * const draft = withFeature(note, "clearTitle", (form) => () => form.field("title").setValue(""));
 * ```
 *
 * Without a definition it returns a step for `withFeatures`, which any
 * definition takes whose forms fit the setup's parameter:
 *
 * ```ts
 * type Titled = Pick<HeadlessForm<{ title: string }, unknown>, "field" | "get">;
 * const withClear = withFeature("clearTitle", (form: Titled) => () => form.field("title").setValue(""));
 * const draft = withFeatures(note, withHistory(), withClear);
 * ```
 *
 * Ask for `get` when you ask for `field`. TypeScript compares generic functions
 * loosely, so `field` alone would also fit a form without the title.
 *
 * For an API whose type depends on the form, write a generic function and pass its type parameters on:
 *
 * ```ts
 * const withValues = <D extends MountableDefinition>(definition: D & CheckFeature<"values", D>) =>
 *   withFeature<D, "values", () => InputOf<D>>(definition, "values", (form) => () => form.get().values);
 * ```
 */
export function withFeature<const Name extends string, Api, Needed extends object = object>(
  name: Name & CheckCustomName<Name>,
  setup: (form: Needed, onConnect: Connection["add"]) => Api,
): CustomFeatureStep<Name, Needed, Api>;
export function withFeature<D extends MountableDefinition, const Name extends string, Api>(
  definition: D & CheckFeature<Name, D>,
  name: Name & CheckCustomName<Name>,
  setup: (form: FormFrom<D>, onConnect: Connection["add"]) => Api,
): FeaturedDefinition<D, { readonly [K in Name]: Api }>;
export function withFeature(...args: [name: string, setup: Setup] | [definition: MountableDefinition, name: string, setup: Setup]): unknown {
  if (args.length === 3) return add(...args);
  const [name, setup] = args;
  refuseReserved(name);
  return (definition: MountableDefinition) => add(definition, name, setup);
}

type Setup = (form: never, onConnect: Connection["add"]) => unknown;

function refuseReserved(name: string): void {
  if (name === "journal" || name === "connection") throw misuse(`Feature name "${name}" is reserved.`);
}

function add(definition: MountableDefinition, name: string, setup: Setup) {
  refuseReserved(name);
  return extend(definition, () => ({
    install(plan) {
      const connected = plan.features.some((step) => step.name === "connection") ? plan : connection()(plan);
      return addFeature(connected, {
        name,
        requires: ["connection"],
        // Earlier steps have installed their APIs and the connection above, and the overloads checked the form.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        setup: (form) => setup(form as never, (form as { readonly connection: Connection }).connection.add),
      });
    },
  }));
}
