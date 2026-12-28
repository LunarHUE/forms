import type { ResolveArgs, ResolvedDefinition } from "../define/definition.js";
import { createCleanups } from "../define/cleanups.js";
import { mountInstance, type InstanceOptions, type Mounted, type Submission } from "./mount-instance.js";
import { installPlan, type FeaturePlan, type OnCleanup } from "../features/plan.js";

export interface MountOptions<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Features extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
> extends Omit<InstanceOptions<Input, Output, Props, Result, Form, Store, Intent, Errors, Placed, Resolved>, "createForm" | "cleanups"> {
  /**
   * A function makes the plan for each new form, so that features can be given
   * that form. What it registers with `onCleanup` runs after their cleanups.
   */
  readonly features: FeaturePlan<Form, Features> | ((form: Form, onCleanup: OnCleanup) => FeaturePlan<Form, Features>);
  /** Makes the form the plan was started for. Return a new object each time, since features are installed on it. */
  readonly createForm: (store: Store, submission: Submission<Intent, Awaited<Result>>) => NoInfer<Form>;
}

/**
 * Makes one form instance. It resolves the definition with `props`, starts the
 * given engine and installs the features. Instances share only what the
 * definition and the options share by reference. If making the plan or a
 * feature's setup throws, the instance is disposed and that error reaches the
 * caller, even if a cleanup throws too.
 */
export function mount<
  Input,
  Output,
  Props,
  Result,
  Form extends object,
  Features extends object,
  Store,
  Intent,
  Errors,
  Placed,
  Resolved extends ResolvedDefinition<Input, Output, Props, Result> = ResolvedDefinition<Input, Output, Props, Result>,
>(
  { features, createForm, ...options }: MountOptions<Input, Output, Props, Result, Form, Features, Store, Intent, Errors, Placed, Resolved>,
  ...props: ResolveArgs<Props>
): Mounted<Form & Features, Intent, Awaited<Result>> {
  const cleanups = createCleanups();
  return mountInstance(
    {
      ...options,
      cleanups,
      createForm(store: Store, submission) {
        const made = createForm(store, submission);
        return installPlan(typeof features === "function" ? features(made, cleanups.add) : features, made, cleanups.add);
      },
    },
    ...props,
  );
}
