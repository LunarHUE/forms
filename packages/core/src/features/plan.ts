import { misuse } from "../misuse.js";
/** Carries a plan's types. Never set at runtime. */
declare const types: unique symbol;

/**
 * Registers a function that releases what a setup acquired. The owner of the
 * form instance runs it once, when it disposes the instance or a setup throws.
 */
export type OnCleanup = (cleanup: () => void) => void;

/** One feature in a plan. The plan holds what to run, never what a run returned. */
export interface PlannedFeature {
  readonly name: string;
  readonly requires: readonly string[];
  /** Makes the feature's API for one form instance. */
  readonly setup: (form: object, onCleanup: OnCleanup) => unknown;
}

/**
 * The features to install on each instance of a form, in order. A plan is
 * immutable. Adding a feature returns a new plan, so two forms can extend the
 * same one. `Form` is the form before any feature, and `Features` has each
 * planned feature's API under its name.
 */
export interface FeaturePlan<Form extends object, Features extends object> {
  readonly [types]?: { readonly form: Form; readonly features: Features };
  /** The names the form itself uses. */
  readonly reserved: readonly string[];
  readonly features: readonly PlannedFeature[];
}

/** The features of a form that has none. */
// oxlint-disable-next-line typescript/no-empty-object-type
export type NoFeatures = {};

/** Names that would make the form thenable or hide a member every object has. */
export type BuiltInName = "then" | "__proto__" | keyof typeof Object.prototype;

const isBuiltIn = (name: string): boolean => name === "then" || name in Object.prototype;

/**
 * Starts a plan with no features. `reserved` lists every member of the form,
 * so a feature that would replace one fails when the plan is made. The type
 * needs all of them: `featurePlan<Form>({ id: true, reset: true })`.
 */
export function featurePlan<Form extends object>(
  reserved: { readonly [K in keyof Form]-?: true },
): FeaturePlan<Form, NoFeatures> {
  return emptyPlan(Object.keys(reserved));
}

/** `featurePlan` for a form that is already made. It reserves every member the form has. */
export function featurePlanOf<Form extends object>(form: Form): FeaturePlan<Form, NoFeatures> {
  return emptyPlan(Object.keys(form));
}

const emptyPlan = (reserved: readonly string[]) => Object.freeze({ reserved: Object.freeze(reserved), features: Object.freeze([]) });

/** Returns `plan` with `feature` at the end. Throws when its name is taken or a requirement isn't planned before it. */
export function addFeature<Form extends object, Features extends object>(
  plan: FeaturePlan<Form, object>,
  feature: PlannedFeature,
): FeaturePlan<Form, Features> {
  const { name, requires } = feature;
  const planned = new Set(plan.features.map((other) => other.name));
  if (isBuiltIn(name) || plan.reserved.includes(name)) throw misuse(`Feature name "${name}" is reserved.`);
  if (planned.has(name)) throw misuse(`Feature "${name}" is already in this form.`);
  const missing = requires.find((required) => !planned.has(required));
  if (missing !== undefined) throw misuse(`Feature "${name}" requires "${missing}". Add "${missing}" before it.`);
  return Object.freeze({
    reserved: plan.reserved,
    features: Object.freeze([...plan.features, Object.freeze({ ...feature, requires: Object.freeze([...requires]) })]),
  });
}

/**
 * Runs each feature's setup for `form`, in order, and puts what it returns at
 * `form[name]`. Call it once for each new form instance. Every name is checked
 * before the first setup runs. If a setup throws, the features before it stay
 * on `form`, so discard that instance.
 *
 * The caller disposes the form and runs what `onCleanup` collects, also when
 * this throws.
 */
export function installPlan<Form extends object, Features extends object>(
  plan: FeaturePlan<Form, Features>,
  form: Form,
  onCleanup: OnCleanup,
): Form & Features {
  for (const { name } of plan.features) {
    if (name in form) throw misuse(`Feature "${name}" would replace a member of the form.`);
  }
  for (const { name, setup } of plan.features) {
    // Not writable, so nothing swaps the API that later features hold.
    Object.defineProperty(form, name, { value: setup(form, onCleanup), enumerable: true });
  }
  // The loop above defined every key of `Features`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return form as Form & Features;
}

const refuseCleanup: OnCleanup = () => {
  throw misuse("This form can't run feature cleanups, because nothing disposes it.");
};

/**
 * `installPlan` for a form that may have nothing to dispose it. Without
 * `onCleanup`, a setup that registers a cleanup throws. `mount` always has one
 * and calls `installPlan`, so a bundled form doesn't have this error.
 */
export const installFeatures = <Form extends object, Features extends object>(
  plan: FeaturePlan<Form, Features>,
  form: Form,
  onCleanup: OnCleanup = refuseCleanup,
): Form & Features => installPlan(plan, form, onCleanup);
