import type { DefinitionInstance, PropsOf, ResolveArgs } from "../define/definition.js";
import type { UpdateOf } from "../define/headless.js";
import { type FeaturedDefinition, type FormFrom, type InstallFeature, type MountableDefinition, withFeature } from "../define/with-feature.js";
import type { FormError } from "../errors.js";
import type { FeaturePlan, NoFeatures } from "../features/plan.js";

/** One instance of `D`, with the type of its whole form. */
export type MountedInstance<D extends MountableDefinition> = Omit<DefinitionInstance, "form"> & { readonly form: FormFrom<D> };

/** Mounts a public definition as the adapters do. */
export function mountDefinition<D extends MountableDefinition>(definition: D, ...props: ResolveArgs<PropsOf<D>>): MountedInstance<D> {
  const instance = definition["~mount"]?.(...props);
  if (!instance) throw new Error("Only a definition made with `define` or `withEngine` can be mounted.");
  // `FormFrom` is the type that `useForm` and `createForm` give this form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return instance as unknown as MountedInstance<D>;
}

/** The path of an error of a field in a group or a row, or an empty one. `FormError` has no type for it. */
export const errorPath = (error: FormError): readonly unknown[] => ("path" in error && Array.isArray(error.path) ? error.path : []);

/**
 * Adds features to a definition as `withHistory` and the other steps do, for
 * tests of a feature's own options or of one that stands in for another.
 */
export function withPlan<D extends MountableDefinition, Features extends object>(
  definition: D,
  install: (
    plan: FeaturePlan<FormFrom<D>, NoFeatures>,
    form: FormFrom<D>,
    update: UpdateOf<FormFrom<D>>,
  ) => FeaturePlan<FormFrom<D>, Features>,
): FeaturedDefinition<D, Features> {
  // The steps know a form only as some headless one. This one is made from `definition`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return withFeature<D, Features>(definition, () => ({ install: install as unknown as InstallFeature }));
}
