import { baselineOnSubmit } from "../features/baseline-on-submit.js";
import { type CheckFeature, type FeaturedDefinition, type MountableDefinition, withFeature } from "./with-feature.js";

/** The step that `withBaselineOnSubmit` returns. */
export type BaselineStep = <D extends MountableDefinition>(
  definition: D & CheckFeature<"baselineOnSubmit", D>,
) => FeaturedDefinition<D, { readonly baselineOnSubmit: void }>;

/**
 * Makes a form clean again once a submission succeeds. What was sent becomes
 * the baseline, so `dirty` and a later `reset` go by it:
 *
 * ```ts
 * const note = withFeatures(define({ defaultValues: { text: "" }, onSubmit: save }), withBaselineOnSubmit());
 * ```
 *
 * Values edited during the submission stay, and are dirty. If `rebase` or a
 * store changed the baseline meanwhile, what it changed stays too. With
 * `withAutosave`, each autosave that succeeds also makes the form clean.
 */
export function withBaselineOnSubmit(): BaselineStep {
  return (definition) => withFeature(definition, () => ({ install: (plan, form, update) => baselineOnSubmit(form, update)(plan) }));
}
