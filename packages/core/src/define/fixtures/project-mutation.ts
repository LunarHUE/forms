import type { FormError } from "../../errors.js";
import { field, validate } from "../../fields/field.js";
import { mountDefinition } from "../../fixtures/mount.js";
import { createSubmissionEngine, type SubmissionEngine } from "../../submission/engine.js";
import type { PlatformAbortSignal } from "../../value.js";
import { configOption, type ConfigOption } from "../extension.js";
import { pipe } from "../pipe.js";
import { withEngine } from "../with-engine.js";
import { withFields } from "../with-fields.js";
import { withSubmission } from "../with-submission.js";
import { withValidation } from "../with-validation.js";

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly slug: string;
}

export interface SaveArguments {
  action: "draft" | "publish";
  notify: boolean;
}

export interface SaveRequest extends Project, Readonly<SaveArguments> {}

export type SaveResponse =
  | { readonly status: "saved"; readonly project: Project }
  | { readonly status: "refused"; readonly errors: { readonly name?: FormError; readonly slug?: FormError } };

export type SaveProject = (request: SaveRequest, options: { readonly signal: PlatformAbortSignal }) => Promise<SaveResponse>;

/** What one mounted form depends on. */
export interface ProjectProps {
  readonly project: Project;
  readonly notify: boolean;
  readonly save: SaveProject;
  /** Stands for a cache update. */
  readonly onSaved: (project: Project) => void;
}

/** Runs once for each submission that succeeds. `mountProject` calls it. */
export interface OnSuccess extends ConfigOption {
  readonly onSuccess?: (result: this["~form"]["result"], props: this["~form"]["props"]) => void;
}

/** What an app would share between its mutation forms. Each form adds its own arguments. */
export const mutationFormWith = (engine: SubmissionEngine) => pipe(withEngine(engine), configOption<OnSuccess>("onSuccess"), withFields, withValidation);
export const mutationForm = mutationFormWith(createSubmissionEngine);

const required = validate((value: string) => (value.trim() ? undefined : { message: "Required" }));

const projectFormWith = (engine: SubmissionEngine) => pipe(mutationFormWith(engine), withSubmission<SaveArguments>())(({ project, notify }: ProjectProps) => ({
  fields: { name: field("", required), slug: field("", required) },
  defaultValues: { name: project.name, slug: project.slug },
  submitDefaults: { action: "draft", notify },
  onSubmit: async (values, { intent, props, reject, signal }) => {
    const response = await props.save({ id: props.project.id, ...values, ...intent }, { signal });
    if (response.status === "saved") return response.project;
    reject(response.errors);
    return undefined;
  },
  onSuccess: (saved, props) => {
    if (saved) props.onSaved(saved);
  },
}));

export const projectForm = projectFormWith(createSubmissionEngine);

/** Mounts `projectForm` and runs its `onSuccess`. */
export function mountProject(props: ProjectProps, engine: SubmissionEngine = createSubmissionEngine) {
  const definition = projectFormWith(engine);
  // The mounted form doesn't have the custom options.
  const { onSuccess } = definition.resolve(props);
  const mounted = mountDefinition(definition, props);
  mounted.form.status.subscribe((status) => {
    if (status.status === "succeeded") onSuccess?.(status.result, props);
  });
  return mounted;
}
