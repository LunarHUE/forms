import { describe, expectTypeOf, it } from "vitest";
import type { FormError } from "../errors.js";
import { field } from "../fields/field.js";
import { createSubmissionEngine, type Settlement } from "../submission/engine.js";
import type { ErrorPlacement } from "../submission/place.js";
import type { PlatformAbortSignal } from "../value.js";
import type { InputOf, OutputOf, PropsOf, ResultOf } from "./definition.js";
import { configOption } from "./extension.js";
import {
  mountProject,
  mutationForm,
  projectForm,
  type OnSuccess,
  type Project,
  type ProjectProps,
  type SaveArguments,
} from "./fixtures/project-mutation.js";
import type { SubmitStatus } from "./headless.js";
import { pipe } from "./pipe.js";
import { mountFields } from "./with-output.js";
import { withSubmission } from "./with-submission.js";

interface Values {
  name: string;
  slug: string;
}
type Saved = Project | undefined;

declare const props: ProjectProps;
declare function rename(name: string): Promise<{ version: number }>;

const define = pipe(mutationForm, withSubmission<SaveArguments>());

describe("a mutation form", () => {
  it("infers its types from the definition", () => {
    expectTypeOf<InputOf<typeof projectForm>>().toEqualTypeOf<Values>();
    expectTypeOf<OutputOf<typeof projectForm>>().toEqualTypeOf<Values>();
    expectTypeOf<PropsOf<typeof projectForm>>().toEqualTypeOf<ProjectProps>();
    expectTypeOf<ResultOf<typeof projectForm>>().toEqualTypeOf<Saved>();
    expectTypeOf(projectForm.resolve(props).onSuccess).toEqualTypeOf<((result: Saved, props: ProjectProps) => void) | undefined>();
  });

  it("types submit the same when mounted directly and through the app's helper", () => {
    const { form } = mountFields({ definition: projectForm, engine: createSubmissionEngine }, props);
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[overrides?: Partial<SaveArguments>]>();
    expectTypeOf(form.submit).returns.toEqualTypeOf<Promise<Settlement<SaveArguments, Saved>>>();
    expectTypeOf(form.status.get()).toEqualTypeOf<SubmitStatus<Saved, SaveArguments>>();
    expectTypeOf(mountProject(props).form).toEqualTypeOf<typeof form>();
    // @ts-expect-error The action is one of two literals.
    void form.submit({ action: "delete" });
    // @ts-expect-error A dependency isn't an argument.
    void form.submit({ save: props.save });
  });

  it("requires each instance's dependencies", () => {
    const { save, ...rest } = props;
    expectTypeOf(save).toEqualTypeOf<ProjectProps["save"]>();
    // @ts-expect-error There are no props.
    void (() => mountFields({ definition: projectForm, engine: createSubmissionEngine }));
    // @ts-expect-error `save` is missing.
    void (() => mountFields({ definition: projectForm, engine: createSubmissionEngine }, rest));
    // @ts-expect-error `save` resolves to a response.
    void (() => mountFields({ definition: projectForm, engine: createSubmissionEngine }, { ...rest, save: async () => "saved" }));
  });

  it("infers the handler and the option without annotations", () => {
    const definition = define(({ project }: ProjectProps) => ({
      fields: { name: field(""), slug: field("") },
      defaultValues: { name: project.name },
      onSubmit: (values, ctx) => {
        expectTypeOf(values).toEqualTypeOf<Values>();
        expectTypeOf(ctx.intent).toEqualTypeOf<SaveArguments>();
        expectTypeOf(ctx.props).toEqualTypeOf<ProjectProps>();
        expectTypeOf(ctx.signal).toEqualTypeOf<PlatformAbortSignal>();
        expectTypeOf(ctx.reject({ slug: { message: "Taken" } })).toEqualTypeOf<ErrorPlacement<Values, FormError> | undefined>();
        // @ts-expect-error The form has no such field.
        ctx.reject({ slgu: { message: "Taken" } });
        return rename(values.name);
      },
      onSuccess: (result, own) => {
        expectTypeOf(result).toEqualTypeOf<{ version: number }>();
        expectTypeOf(own).toEqualTypeOf<ProjectProps>();
      },
    }));
    const { form } = mountFields({ definition, engine: createSubmissionEngine }, props);
    // Without `submitDefaults`, each submit passes every argument.
    expectTypeOf(form.submit).parameters.toEqualTypeOf<[args: SaveArguments]>();
    expectTypeOf<ResultOf<typeof definition>>().toEqualTypeOf<{ version: number }>();
  });
});

describe("limits", () => {
  it("needs onSubmit before an option that reads its result", () => {
    define({
      fields: { name: field("") },
      onSuccess: (result) => {
        expectTypeOf(result).toEqualTypeOf<undefined>();
      },
      // @ts-expect-error onSuccess came first and fixed the result as undefined.
      onSubmit: (values) => rename(values.name),
    });
  });

  it("takes no option after the submission step", () => {
    expectTypeOf(define).not.toHaveProperty("optionNames");
    // @ts-expect-error Options go before withOutput and withSubmission.
    void (() => pipe(define, configOption<OnSuccess>("onSuccess")));
  });

  it("doesn't return custom options from the mount", () => {
    expectTypeOf(mountFields({ definition: projectForm, engine: createSubmissionEngine }, props)).not.toHaveProperty("onSuccess");
  });
});
