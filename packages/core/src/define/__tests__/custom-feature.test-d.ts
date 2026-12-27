import { expectTypeOf, it } from "vitest";
import { define, withFeature } from "../../index.js";

it("infers the feature API and rejects collisions", () => {
  const note = define({ defaultValues: { title: "Draft" } });
  const titled = withFeature(note, "title", (form) => () => form.get().values.title);
  expectTypeOf(titled["~mount"]().form.title).toEqualTypeOf<() => string>();
  // @ts-expect-error already installed
  withFeature(titled, "title", () => 0);
  // @ts-expect-error form member
  withFeature(note, "submit", () => 0);
  // @ts-expect-error thenable
  withFeature(note, "then", () => 0);
  // @ts-expect-error lifecycle resource
  withFeature(note, "connection", () => 0);
});
