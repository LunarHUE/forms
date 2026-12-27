import { type Autosave, autosave } from "../features/autosave.js";
import type { FeatureError } from "../features/feature.js";
import { autosaveEngine } from "../submission/autosave-engine.js";
import { slotOf } from "../submission/watch.js";
import { connected } from "./plan-steps.js";
import { prepareMount } from "./prepare-mount.js";
import { type CheckFeature, type FeaturedDefinition, type FormFrom, type MountableDefinition, withFeature } from "./with-feature.js";

export interface AutosaveOptions<Args> {
  /** How long after the last edit it saves, in milliseconds. 800 by default. */
  readonly wait?: number | undefined;
  /** What an autosave passes to `submit`. Required when the form's `submit` needs arguments. */
  readonly args?: Args;
}

/** `unknown` when the forms of `D` can be submitted with `Args`. */
type CheckArgs<D extends MountableDefinition, Args> = FormFrom<D> extends { submit(this: void, ...call: infer Call): unknown }
  ? ([Args] extends [undefined] ? [] : [args: Args]) extends Call
    ? unknown
    : FeatureError<"Set args to what the form's submit takes.">
  : never;

/** The step that `withAutosave` returns. */
export type AutosaveStep<Args> = <D extends MountableDefinition>(
  definition: D & CheckArgs<D, Args> & CheckFeature<"autosave", D>,
) => FeaturedDefinition<D, { readonly autosave: Autosave }>;

/**
 * Submits each form on its own once the user stops editing. The form also has
 * `autosave`, with `flush`, `unsaved`, `markSaved` and a `status` to subscribe
 * to:
 *
 * ```ts
 * const definePost = pipe(define, withSubmission<{ action: "draft" | "publish" }>());
 * const post = withFeatures(
 *   definePost({ defaultValues: { title: "" }, onSubmit: (values, { intent }) => save(values, intent.action) }),
 *   withAutosave({ wait: 500, args: { action: "draft" } }),
 * );
 * // In a component:
 * const form = useForm(post);
 * void form.submit({ action: "publish" });
 * ```
 *
 * An autosave validates and runs `onSubmit` as any submission does, but the
 * form's own `status` doesn't show it. Without `withSubmission`, `onSubmit`
 * can't tell it from a click.
 *
 * A `submit` during an autosave isn't lost. `status` is `submitting` at once,
 * and the submission starts when the autosave has settled, with its own
 * arguments and the values the form has then. With an engine that replaces the
 * pending attempt, such as `latestWins`, it cancels the autosave instead.
 *
 * It saves only while the form's component is mounted. An unmount drops what is
 * still waiting, so call `flush` before it. With `withStore`, a change of the
 * store's values is saved too.
 */
export function withAutosave<const Args = undefined>({ wait, args }: AutosaveOptions<Args> = {}): AutosaveStep<Args> {
  return (definition) =>
    withFeature(
      prepareMount(definition, (options) => ({ ...options, engine: autosaveEngine(options.engine) })),
      () => ({
        install(plan, form) {
          // `CheckArgs` checked what it is called with. A `FeatureForm` tells nothing of arguments.
          const submit: (...call: readonly unknown[]) => ReturnType<typeof form.submit> = form.submit;
          const call = args === undefined ? [] : [args];
          // `autosaveEngine` made the slot with the form.
          const quietly = slotOf(form.get)?.quietly;
          const save = () => submit(...call);
          return autosave(form, () => (quietly ? quietly(save) : save()), wait)(connected(plan));
        },
      }),
    );
}
