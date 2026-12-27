import { describe, expectTypeOf, it } from "vitest";
import { pipe } from "../../define/pipe.js";
import { type Connection, connection } from "../connection.js";
import { feature, type FeatureContext } from "../feature.js";
import { featurePlan, installFeatures } from "../plan.js";

const base = featurePlan<object>({});
const socket = feature({
  name: "socket",
  requires: ["connection"],
  setup: ({ form, onCleanup }: FeatureContext<{ connection: Connection }>, url: string) => {
    onCleanup(form.connection.add(() => () => {}));
    // @ts-expect-error A resource says how to stop it.
    form.connection.add(() => {});
    return { url };
  },
});

describe("connection types", () => {
  it("is on the form under its name, beside the features that require it", () => {
    const plan = pipe(base, connection(), socket("/"));
    const mount = () => installFeatures(plan, {});
    expectTypeOf<ReturnType<typeof mount>["connection"]>().toEqualTypeOf<Connection>();
    expectTypeOf<ReturnType<typeof mount>["socket"]>().toEqualTypeOf<{ url: string }>();
  });

  it("must come before them", () => {
    expectTypeOf(socket).parameters.toEqualTypeOf<[url: string]>();
    // @ts-expect-error connection is missing.
    pipe(base, socket("/"));
    // @ts-expect-error connection comes later.
    pipe(base, socket("/"), connection());
  });
});
