import { expectTypeOf, it } from "vitest";
import { type FieldHandle, type FieldsetError, ownError, useSelector } from "../index.js";

const useOwnError = (field: FieldHandle<string[], FieldsetError>) => useSelector(field, ownError(field));

it("keeps the field error type", () => {
  expectTypeOf(useOwnError).returns.toEqualTypeOf<FieldsetError | undefined>();
});
