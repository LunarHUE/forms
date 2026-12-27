import type { DefinitionInstance, PropsOf, ResolveArgs } from "../define/definition.js";
import type { FormFrom, MountableDefinition } from "../define/with-feature.js";

/** One instance of `D`, with the type of its whole form. */
export type MountedInstance<D extends MountableDefinition> = Omit<DefinitionInstance, "form"> & { readonly form: FormFrom<D> };

/** Mounts a public definition as the adapters do. */
export function mount<D extends MountableDefinition>(definition: D, ...props: ResolveArgs<PropsOf<D>>): MountedInstance<D> {
  const instance = definition["~mount"]?.(...props);
  if (!instance) throw new Error("Only a definition made with `define` or `withEngine` can be mounted.");
  // `FormFrom` is the type that `useForm` and `createForm` give this form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return instance as unknown as MountedInstance<D>;
}
