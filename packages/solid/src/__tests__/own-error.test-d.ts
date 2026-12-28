import { expectTypeOf, it } from "vitest";
import { createSelection, type FieldHandle, type FieldsetError, ownError } from "../index.js";

const read = (field: FieldHandle<string[], FieldsetError>) => createSelection(field, ownError(field));

it("keeps the field error type", () => {
  expectTypeOf(read).returns.toEqualTypeOf<() => FieldsetError | undefined>();
});
