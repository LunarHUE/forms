// @vitest-environment node
import { expect, it, onTestFinished } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { connection } from "../../core/src/features/connection.js";
import { feature } from "../../core/src/features/feature.js";
import { journal } from "../../core/src/features/journal.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { hookKey } from "./hook.js";
import { mountedDevtools } from "./mounted.js";

const contact = defineForm(({ name }: { name: string }) => ({ defaultValues: { name }, onSubmit: () => "sent" }));

/** One server request, which mounts a form and never connects it. */
function request(name: string) {
  const { form, dispose } = mountForm(
    { definition: contact, engine, features: (plan, made) => pipe(plan, journal(), connection(), feature(mountedDevtools)(made)) },
    { name },
  );
  onTestFinished(dispose);
  return form;
}

it("shares nothing between requests on a server", async () => {
  expect(typeof document).toBe("undefined");
  const before = Reflect.ownKeys(globalThis);
  const [ada, lin] = [request("Ada"), request("Lin")];
  ada.field("name").setValue("Grace");
  await ada.submit();
  expect(ada.get().values).toEqual({ name: "Grace" });
  expect(lin.get().values).toEqual({ name: "Lin" });
  expect(Reflect.ownKeys(globalThis)).toEqual(before);
  expect(hookKey in globalThis).toBe(false);
});
