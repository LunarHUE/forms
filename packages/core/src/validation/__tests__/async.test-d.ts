import { expectTypeOf, it } from "vitest";
import type { FormError } from "../../errors.js";
import type { PlatformAbortSignal } from "../../value.js";
import { createAsyncChecks, type AsyncCheckOutcome } from "../async.js";

const checks = createAsyncChecks<"name" | "email">();

it("infers the result from the check", () => {
  const outcome = checks.run(
    "name",
    async (signal): Promise<readonly FormError[]> => {
      expectTypeOf(signal).toEqualTypeOf<PlatformAbortSignal>();
      return [];
    },
    (result) => {
      if (result.status === "fulfilled") expectTypeOf(result.value).toEqualTypeOf<readonly FormError[]>();
      else expectTypeOf(result.reason).toEqualTypeOf<unknown>();
      // @ts-expect-error A cancelled run is never applied.
      void (result.status === "cancelled");
    },
  );
  expectTypeOf(outcome).toEqualTypeOf<Promise<AsyncCheckOutcome<readonly FormError[]>>>();
  expectTypeOf(checks.run("name", () => 1, () => {})).toEqualTypeOf<Promise<AsyncCheckOutcome<number>>>();
});

it("takes only its own keys", () => {
  expectTypeOf(checks.cancel).parameters.toEqualTypeOf<["name" | "email"]>();
  // @ts-expect-error There is no such key.
  checks.cancel("age");
  // @ts-expect-error There is no such key.
  void checks.run("age", () => 1, () => {});
});
