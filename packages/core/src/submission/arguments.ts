type Intersection<T> = (T extends unknown ? (value: T) => void : never) extends (value: infer All) => void ? All : never;

/** Is never for a union of object types, whose members a partial override could mix. */
export type SingleShape<Args> = [Args] extends [Intersection<Args>] ? unknown : never;

/**
 * Makes the function that turns one submit call's arguments into the engine's
 * intent, such as which button was pressed. A form without arguments doesn't
 * need it.
 *
 * With defaults, a call can leave out all or some of them. Without defaults,
 * every call passes the complete arguments.
 *
 * Call it once for each form instance, where the defaults can come from that
 * instance's props. Write the type out, since TypeScript widens `"draft"` to a
 * string:
 *
 * ```ts
 * interface SaveArguments {
 *   action: "draft" | "publish";
 *   notify: boolean;
 * }
 * const resolve = submissionArguments<SaveArguments>({ action: props.action, notify: false });
 * const submit = (overrides?: Partial<SaveArguments>) => engine.submit(resolve(overrides));
 * void submit({ action: "publish" });
 * ```
 *
 * Every call returns a new object, and an override lasts for that call only.
 * The copies are one level deep, so nested objects are shared. An argument
 * passed as undefined replaces its default.
 *
 * A union of object types can't have defaults, because one member's defaults
 * could be mixed with another's overrides. Leave them out and pass a whole
 * member each time.
 */
export function submissionArguments<Args extends object>(): (args: Args) => Args;
export function submissionArguments<Args extends object>(
  defaults: Args & SingleShape<Args>,
): (overrides?: Partial<Args>) => Args;
export function submissionArguments<Args extends object>(defaults?: Args): (args: Args) => Args {
  const own = { ...defaults };
  return (args) => ({ ...own, ...args });
}
