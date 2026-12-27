import type { Fieldset, FieldsetInput } from "../fields/fieldset.js";
import { findPlace, places, type TrackedRows } from "../fields/keyed-rows.js";
import type { FormState } from "../internal/form-state.js";
import { keepRowErrors, placeRowErrors, type PathError, type SubmittedRowErrors } from "../submission/place-rows.js";
import type { DefinitionInstance } from "./definition.js";
import { prepareMount } from "./with-engine.js";

type Input = FieldsetInput<Fieldset>;
type Rows = (key: string) => TrackedRows | undefined;
type Mount = (...props: readonly unknown[]) => DefinitionInstance;

/**
 * Add after withReject or withSubmission on a form with rows or validation.
 * A name like `members.0.email` refers to the submitted input. The report
 * gives the current path or explains why the error could not be applied.
 * Use each's keyOf to match rows that moved during the request.
 */
export function withRowErrors<D extends { readonly "~rowErrors": (config: never) => unknown }>(define: D): D["~rowErrors"];
export function withRowErrors(define: unknown): unknown {
  // The submission step always supplies a mount. It owns the config's types.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const base = define as (config: unknown) => { readonly "~mount": Mount };
  return (config: unknown) => {
    const definition = base(config);
    const mount: Mount = (...props) => {
      let rows: Rows | undefined;
      const prepared = prepareMount(definition, (options) => {
        const resolved = options.definition.resolve();
        // The preceding steps supply the normalized fields and per-instance wiring.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        const { fields, "~submission": wiring } = resolved as typeof resolved & { fields: Fieldset; "~submission": object };
        const nested = new WeakSet();
        // Keyed handles already move their own errors. Only track other paths here.
        const add = (error: PathError) => {
          const path = error.path ?? [];
          const key = String(path[0]);
          const list = rows?.(key);
          const cell = list && findPlace(list, () => ({ path: [key] }), path, 1);
          if (cell) places.set(error, cell);
          else nested.add(error);
        };
        const place = (form: FormState<Input>, input: Input, errors: SubmittedRowErrors<Input>) =>
          placeRowErrors(form, fields, input, errors, { add });
        return {
          ...options,
          definition: { resolve: () => ({ ...resolved, "~submission": { ...wiring, place } }) },
          wrapState: (state) => keepRowErrors(options.wrapState?.(state) ?? state, fields, nested),
        };
      });
      const instance = prepared["~mount"](...props);
      // Only withRows adds this member.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      rows = (instance.form as { rows?: Rows }).rows;
      return instance;
    };
    return { ...definition, "~mount": mount, "~features": { mount, setups: [] } };
  };
}
