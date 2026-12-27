import { equalValues, own } from "../internal/equality.js";
import { saveHooks, savedBaselines } from "../internal/save-hooks.js";
import { feature, type FeatureStep } from "./feature.js";
import type { AnySnapshot } from "./journal.js";
import type { NoFeatures } from "./plan.js";
import { planRebase } from "./rebase-plan.js";

/** What `baselineOnSubmit` needs of the form. Any form from the mount functions fits. */
export interface BaselineForm<S extends AnySnapshot> {
  /** Must be the mounted form's own, by which the form finds the hook. */
  get(this: void): S;
}

/**
 * Makes the values a successful submission sent the form's baseline, so a form
 * that stays on screen after saving is clean again. It takes the form and the
 * `update` that the `features` option gets:
 *
 * ```ts
 * const { form } = mountForm({
 *   definition,
 *   engine,
 *   features: (plan, form, update) => pipe(plan, baselineOnSubmit(form, update)),
 * });
 * ```
 *
 * Only a submission that ends `succeeded` moves the baseline, whether it was
 * visible or kept quiet by `quietSaves`. The new baseline is the `input` that
 * `onSubmit` got in its context. Values edited since then stay as they are and
 * are dirty where they differ from it. Errors and touched flags stay too.
 *
 * - **Listeners.** A listener of the form's status or state that hears of the
 *   success finds the new baseline. What a listener throws on it is dropped.
 * - **Newer baselines.** If a `rebase` or a store changed the baseline while the
 *   submission was on its way, what it changed stays, and the rest gets what was
 *   sent. Objects are compared key by key, and an array is one place.
 * - **Rows.** The current rows don't change. With `rebase`, the baseline gets
 *   the rows its items had when they were sent, so a later move can be told.
 * - **History.** The undo steps stay, and undoing past a save is an edit.
 * - **Autosave.** It keeps its own record of what was saved. With this, its
 *   saves also make the form clean.
 * - **Reset.** One during a submission cancels it, so the baseline stays. Later
 *   ones go to what was saved, and `{ to: "initial" }` to the first values.
 */
export const baselineOnSubmit = <S extends AnySnapshot>(
  form: BaselineForm<S>,
  update: (change: Partial<S>) => void,
): FeatureStep<"baselineOnSubmit", NoFeatures, void> =>
  feature({
    name: "baselineOnSubmit",
    setup({ onCleanup }): void {
      // The state holds these members whatever its keys are.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const write = update as unknown as (change: Partial<AnySnapshot>) => void;
      saveHooks.set(form.get, (input, before) => {
        const { values, baseline: now } = form.get();
        // Without a rebase, the very object that was sent, by which `rebase` finds its rows.
        const baseline =
          before === now
            ? input
            : planRebase<object>(
                { current: input, baseline: before, incoming: now, equals: equalValues },
                // `dirty` is about what was sent. Here it matters whether the baseline changed.
                ({ baseline: old, incoming }) => (equalValues(incoming, old) ? "keep" : "take"),
              ).values;
        savedBaselines.add(baseline);
        try {
          write({
            baseline,
            dirty: Object.fromEntries(
              Object.keys({ ...values, ...baseline })
                .filter((key) => !equalValues(own(values, key), own(baseline, key)))
                .map((key) => [key, true]),
            ),
          });
        } catch {
          // A listener threw after the commit. The submission has settled, so nobody can get it.
        }
      });
      onCleanup(() => { saveHooks.delete(form.get); });
    },
  })();
