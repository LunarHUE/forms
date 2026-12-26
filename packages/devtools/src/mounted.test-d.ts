import { describe, expectTypeOf, it } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { connection } from "../../core/src/features/connection.js";
import { feature } from "../../core/src/features/feature.js";
import { journal } from "../../core/src/features/journal.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { mountedDevtools } from "./mounted.js";

const definition = defineForm({ defaultValues: { name: "", age: 0 }, onSubmit: () => 1 });
const devtools = feature(mountedDevtools);

describe("mountedDevtools", () => {
  it("fits a mounted form that has a journal and a connection", () => {
    const { form } = mountForm({
      definition,
      engine,
      features: (plan, made) => pipe(plan, journal(), connection(), devtools(made, { enabled: () => true })),
    });
    expectTypeOf(form.get().values.age).toEqualTypeOf<number>();
    expectTypeOf(form.devtools).toEqualTypeOf<void>();
    // @ts-expect-error There is no connection.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, journal(), devtools(made)) });
    // @ts-expect-error There is no journal.
    mountForm({ definition, engine, features: (plan, made) => pipe(plan, connection(), devtools(made)) });
  });
});
