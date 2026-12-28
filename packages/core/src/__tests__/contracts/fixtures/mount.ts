import type { DefinedForm, HeadlessForm } from "../../../index.js";

/** Mounts as the adapters do. */
export function mount<Input, Output, Result, Members extends object>(
  definition: DefinedForm<Input, Output, undefined, Result> & { readonly "~mount": () => { readonly form: Members } },
): Members & Omit<HeadlessForm<Input, Awaited<Result>>, keyof Members> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return definition["~mount"]().form as Members & HeadlessForm<Input, Awaited<Result>>;
}
