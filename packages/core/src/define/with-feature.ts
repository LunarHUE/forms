import type { CheckFree } from "../features/feature.js";
import { featurePlanOf, type FeaturePlan, installPlan, type NoFeatures } from "../features/plan.js";
import type { AnySnapshot } from "../features/journal.js";
import type { Connection } from "../features/connection.js";
import type { AnyDefinition, DefinitionInstance, InputOf, ResultOf } from "./definition.js";
import { connectSteps, type HeadlessForm } from "./headless.js";
import { createCleanups } from "./mount.js";
import type { PrepareMount } from "./with-engine.js";

/** A definition from `define`, whatever steps made its define function. */
export interface MountableDefinition extends AnyDefinition {
  /** Internal, as in `Definition`. */
  readonly "~mount"?: (...props: readonly unknown[]) => DefinitionInstance;
}

/** Any mounted form, as the feature steps use it. */
export type FeatureForm = HeadlessForm<Record<string, unknown>, unknown>;

type LoosePlan = FeaturePlan<FeatureForm, object>;

/** Adds one step's features to the plan of a new form. */
export type InstallFeature = (
  plan: FeaturePlan<FeatureForm, NoFeatures>,
  form: FeatureForm,
  update: (change: Partial<AnySnapshot>) => void,
  fields?: object,
) => LoosePlan;

/** One step's part in one new instance. */
export interface FeatureSetup {
  readonly install: InstallFeature;
  /**
   * What the form starts with in place of its `defaultValues`. A server render and hydration show
   * the values that a form was made with, so a later reset would come too late for them.
   */
  readonly values?: object | undefined;
}

/** Called once for each new instance, before it is made, with the props it is made with. */
export type SetUpFeature = (props: unknown) => FeatureSetup;

/** What the feature steps collect on a definition. */
interface FeatureSteps {
  readonly mount: NonNullable<MountableDefinition["~mount"]>;
  readonly setups: readonly SetUpFeature[];
}

/** The whole form of `D`, whose `~mount` has only what its steps add until the first feature. */
export type FormFrom<D extends MountableDefinition> = D extends { readonly "~mount": (...props: readonly unknown[]) => { readonly form: infer Form } }
  ? D extends { readonly "~features": unknown }
    ? Form
    : // A timed form's handles know more.
      ("field" extends keyof Form ? Omit<HeadlessForm<InputOf<D>, ResultOf<D>>, "field"> : HeadlessForm<InputOf<D>, ResultOf<D>>) & Form
  : HeadlessForm<InputOf<D>, ResultOf<D>>;

/** `D` whose forms also have `Added`. */
export type FeaturedDefinition<D extends MountableDefinition, Added extends object> = Omit<D, "~mount" | "~features"> & {
  /** Internal. The adapters tell by it that `~mount` has the type of the whole form. */
  readonly "~features": object;
  /** Internal, as in `Definition`. */
  readonly "~mount": (...props: readonly unknown[]) => DefinitionInstance & { readonly form: FormFrom<D> & Added };
};

/** `unknown` when the forms of `D` have no `Name` yet. */
export type CheckFeature<Name extends string, D extends MountableDefinition> = CheckFree<Name, object, FormFrom<D>>;

/** Makes one instance with its own features. */
function mountWith({ mount, setups }: FeatureSteps, props: unknown): DefinitionInstance {
  const features = setups.map((setUp) => setUp(props));
  const start = features.find(({ values }) => values)?.values;
  let fields: object | undefined;
  let update: Parameters<InstallFeature>[2] | undefined;
  const prepare: PrepareMount = (options) => ({
    ...options,
    // The steps checked that the values have the form's type.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    ...(start && { definition: { resolve: () => ({ ...options.definition.resolve(), defaultValues: start as never }) } }),
    connect: connectSteps,
    finish(form, write) {
      const resolved = options.definition.resolve();
      if ("fields" in resolved && resolved.fields && typeof resolved.fields === "object") fields = resolved.fields;
      // The state holds these members whatever its keys are.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      update = write as NonNullable<typeof update>;
      return options.finish(form, write);
    },
  });
  const instance = mount(props, prepare);
  const cleanups = createCleanups();
  const dispose = () => { cleanups.dispose(instance.dispose); };

  // `define` mounts a headless form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const made = instance.form as FeatureForm;
  let batch: (<T>(fn: () => T) => T) | undefined;
  // A copy, so that what the features write also goes through the adapter's `batch`.
  const form: FeatureForm & { readonly connection?: Connection } = {
    ...made,
    run: (fn) => (batch ? batch(() => made.run(fn)) : made.run(fn)),
  };
  try {
    let plan: LoosePlan = featurePlanOf<FeatureForm>(form);
    // `finish` ran while the form was made.
    for (const { install } of features) if (update) plan = install(plan, form, update, fields);
    installPlan(plan, form, cleanups.add);
  } catch (error) {
    try {
      dispose();
    } catch {
      // The setup's error is why there is no form, so report that one.
    }
    throw error;
  }

  return {
    ...instance,
    form,
    "~batch"(given) {
      batch = given;
      instance["~batch"]?.(given);
    },
    connect() {
      instance.connect();
      form.connection?.connect();
    },
    disconnect() {
      try {
        instance.disconnect();
      } finally {
        // Last, since a listener of the cancelled submission may still edit, which `persist` then saves.
        form.connection?.disconnect();
      }
    },
    dispose,
  };
}

/**
 * Returns `definition` with one more step. Its earlier steps go into the same plan, so all of them share
 * a journal and a connection. With `first`, the step goes before the others, whatever order they were added in.
 */
export function withFeature<D extends MountableDefinition, Added extends object>(
  definition: MountableDefinition & { readonly "~features"?: object },
  setUp: SetUpFeature,
  first = false,
): FeaturedDefinition<D, Added> {
  const { "~mount": mount } = definition;
  if (!mount) throw new Error("Only a definition made with `define` or `withEngine` can have features.");
  // Only this function sets it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const before = definition["~features"] as FeatureSteps | undefined;
  const setups = before?.setups ?? [];
  const steps: FeatureSteps = { mount: before?.mount ?? mount, setups: first ? [setUp, ...setups] : [...setups, setUp] };
  const extended = { ...definition, "~features": steps, "~mount": (props: unknown) => mountWith(steps, props) };
  // The steps say what their features add.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return extended as unknown as FeaturedDefinition<D, Added>;
}
