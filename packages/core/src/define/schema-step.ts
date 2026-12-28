import { own } from "../internal/equality.js";
import { misuse } from "../misuse.js";
import type { StandardSchemaV1 } from "../standard-schema.js";
import type { ListKeys, ReadDefault, SchemaFieldset } from "./with-schema.js";
import type { WholeChecks } from "./with-validation.js";

/** The config of `withSchema`, as its runtime reads it. `fields` is a map, or what `merge` made. */
export interface LooseConfig extends WholeChecks {
  readonly fields?: object | undefined;
  readonly defaultValues?: object | undefined;
}

/** `whole` is true for the schema in `merge`. A library's reader also takes the `defaultOf` that the step was given. */
export type LooseDefaultOf = ((schema: StandardSchemaV1, whole?: boolean, custom?: unknown) => ReadDefault) | undefined;

/** A reader, as the runtime of `withSchema` and `merge` uses it. */
export interface LooseReader {
  readonly defaultOf?: LooseDefaultOf;
  readonly keysOf?: ListKeys | undefined;
}

export type { SchemaFieldset };

/**
 * Throws for the options that `merge` replaced, unless an earlier step added one of that name.
 * TypeScript doesn't report them in what a callback returns, and nothing would run their checks.
 */
function refuseOld(config: object, names: readonly string[] = []): void {
  const old = ["schema", "extraFields"].find((name) => own(config, name) && !names.includes(name));
  if (old) throw misuse(`Use fields: merge(schema, fields), not "${old}".`);
}

/** The step of `withSchema`. `resolve` makes a field of every schema in one instance's config. */
export const schemaStep =
  (resolve: (config: LooseConfig) => object) =>
  (define: ((config: (props: unknown) => object) => unknown) & { readonly optionNames?: readonly string[] }) =>
  (config: LooseConfig | ((props: unknown) => LooseConfig)) =>
    define((props) => {
      const given = typeof config === "function" ? config(props) : config;
      refuseOld(given, define.optionNames);
      return resolve(given);
    });
