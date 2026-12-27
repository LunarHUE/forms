import { misuse } from "../misuse.js";
import type { DefinitionInstance } from "./definition.js";
import type { PrepareMount } from "./with-engine.js";

/** A definition whose `~mount` takes a `PrepareMount` after the props. Every define function made from `withEngine` makes them. */
interface PreparedDefinition {
  readonly "~mount"?: (...props: readonly unknown[]) => DefinitionInstance;
  /** What `withFeature` keeps. Later features start again from its `mount`, not from `~mount`. */
  readonly "~features"?: object;
}

type Mount = NonNullable<PreparedDefinition["~mount"]>;

/** `mount` whose options go through `change` before any `prepare` of its caller. */
const prepared =
  (mount: Mount, change: PrepareMount): Mount =>
  (props, prepare) =>
    // Only the steps of this folder pass a second argument.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    mount(props, ((options) => (prepare ? (prepare as PrepareMount)(change(options)) : change(options))) satisfies PrepareMount);

/**
 * Returns `definition` with instances made from the options that `change` returns, also once
 * features are added. Throws for a definition that can't be mounted, which only an internal one is.
 */
export function prepareMount<D extends PreparedDefinition>(definition: D, change: PrepareMount): D & { readonly "~mount": Mount } {
  const { "~mount": mount, "~features": features } = definition;
  if (!mount) throw misuse("Only a definition made with `define` or `withEngine` can have features.");
  return {
    ...definition,
    "~mount": prepared(mount, change),
    ...(features && "mount" in features && {
      // `withFeature` puts a mount there.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      "~features": { ...features, mount: prepared(features.mount as Mount, change) },
    }),
  };
}
