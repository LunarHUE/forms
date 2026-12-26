import { expect, it } from "vitest";
import { feature } from "../features/feature.js";
import { featurePlan } from "../features/plan.js";
import { createSubmissionEngine } from "../submission/engine.js";
import type { PlatformAbortSignal } from "../value.js";
import { defineForm } from "./definition.js";
import { configOption, type ConfigOption } from "./extension.js";
import { mount } from "./mount.js";
import { pipe } from "./pipe.js";

interface Summary extends ConfigOption {
  readonly summary?: (values: this["~form"]["input"], props: this["~form"]["props"]) => string;
}
interface AuditConfig<Result> {
  readonly entries: string[];
  readonly log: (result: Result) => string;
}
interface Audit extends ConfigOption {
  readonly audit: AuditConfig<this["~form"]["result"]>;
}
interface Form {
  readonly values: { name: string };
  summary(): string | undefined;
}

const define = pipe(defineForm, configOption<Summary>("summary"), configOption<Audit>("audit"));
const history = feature({
  name: "history",
  setup: () => {
    const entries: string[] = [];
    return { entries, undo: () => entries.pop() };
  },
});

const user = define((props: { id: string; name: string }) => ({
  defaultValues: { name: props.name },
  onSubmit: async (values, ctx) => ({ saved: `${ctx.props.id}:${values.name}` }),
  summary: (values, { id }) => `${id} is ${values.name}`,
  audit: { entries: [], log: (result) => `saved ${result.saved}` },
}));

/** Mounts `user` with a store that reads both custom options. */
const mountUser = (props: { id: string; name: string }) => {
  let entries: readonly string[] = [];
  const mounted = mount({
    definition: user,
    engine: createSubmissionEngine,
    features: pipe(featurePlan<Form>({ values: true, summary: true }), history()),
    createStore: ({ defaultValues, props: given, summary, audit }) => {
      entries = audit.entries;
      return {
        store: { values: defaultValues, summary: () => summary?.(defaultValues, given) },
        hooks: {
          prepare: (_signal: PlatformAbortSignal, _intent: "save") => ({ input: defaultValues, output: { ...defaultValues } }),
          // Annotated, because an inferred state would fix the intent before prepare gives it.
          publish: ({ result }: { readonly status: string; readonly result?: { saved: string } }) => {
            if (result) audit.entries.push(audit.log(result));
          },
        },
      };
    },
    createForm: (store) => ({ ...store }),
  }, props);
  return { ...mounted, entries };
};

it("runs both options, the feature and the engine separately for two instances", async () => {
  const ada = mountUser({ id: "1", name: "Ada" });
  const grace = mountUser({ id: "2", name: "Grace" });

  ada.form.values.name = "Ada L";
  ada.form.history.entries.push("typed");
  expect(ada.form.summary()).toBe("1 is Ada L");
  expect(grace.form.summary()).toBe("2 is Grace");
  expect(grace.form.history.undo()).toBeUndefined();
  expect(ada.form.history.undo()).toBe("typed");

  expect(await ada.submission.submit("save")).toEqual({ status: "succeeded", intent: "save", result: { saved: "1:Ada L" } });
  expect(ada.entries).toEqual(["saved 1:Ada L"]);
  expect(grace.entries).toEqual([]);

  ada.dispose();
  expect(await grace.submission.submit("save")).toEqual({ status: "succeeded", intent: "save", result: { saved: "2:Grace" } });
  expect(grace.entries).toEqual(["saved 2:Grace"]);
  expect(ada.entries).toEqual(["saved 1:Ada L"]);
});
