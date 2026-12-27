import { attach, createFormsCore, type DefinedForm, type FormsConfig, type HeadlessForm, type Part, type Plugins } from "@lunarhue/forms-core";
import { batch, createSignal, onMounted } from "#solid";
import { createUniqueId, onCleanup } from "solid-js";
import { madeBy, madeFrom, useAnyForm, type RuntimeForm } from "./context.js";
import type { RuntimeFocus } from "./focus.js";
import { buildForm, type RuntimeStore } from "./form-runtime.js";
import { pin } from "./field-type.js";
import { scopeCache, type RuntimeEntry, type RuntimeHandle } from "./scope-runtime.js";

export { useAnyForm };

/** `createForms` options with their types erased. */
interface RuntimeOptions extends FormsConfig<Plugins, unknown> {
  readonly focusOnInvalid?: RuntimeFocus;
  readonly fields?: Readonly<Record<string, RuntimeEntry>>;
}

/** Per-form settings with their types erased. */
interface RuntimeSettings {
  readonly id?: string;
  readonly focusOnInvalid?: RuntimeFocus;
  readonly plugins?: Plugins;
}

/** A core definition with its types erased. */
interface RuntimeDefinition {
  createStore(options: unknown, instance?: { readonly id: string; readonly plugins: Plugins | undefined }): RuntimeStore;
}

/** How each definition makes a form, from `createForm`'s arguments after the definition. */
const makers = new WeakMap<object, (args: readonly unknown[]) => RuntimeForm>();

/**
 * Makes `form` one for Solid. Core calls the listeners of a commit one by one,
 * and Solid 1 would run effects between them, so `run` and `reset` are batched.
 */
function adaptHeadless(form: HeadlessForm<unknown, unknown>): RuntimeForm {
  // A submit can start in a component body, so the signal allows owned writes.
  const [status, setStatus] = createSignal(form.status.get(), { ownedWrite: true });
  onCleanup(form.status.subscribe(() => setStatus(form.status.get())));
  return {
    ...form,
    status,
    run: <T>(fn: () => T): T => batch(() => form.run(fn)),
    reset: (options?: Parameters<typeof form.reset>[0]) => batch(() => form.reset(options)),
  };
}

/** See `createForm`. */
export function createFormRuntime(definition: object, ...args: unknown[]): RuntimeForm | undefined {
  const { "~mount": mount }: Pick<DefinedForm<never, never, never, never>, "~mount"> = definition;
  const instance = mount?.(...args);
  if (!instance) return makers.get(definition)?.(args);
  onCleanup(instance.dispose);
  instance["~batch"]?.(batch);
  // Only then, since a form without features has nothing to start, and in Solid 2 the effect takes a hydration id.
  if ("~features" in definition) {
    onMounted(() => {
      try {
        instance.connect();
      } catch (error) {
        // Solid 2 keeps a failed owner until its error boundary goes, and what had started would run until then.
        try {
          instance.dispose();
        } catch {
          // The start's error is why there is nothing to show, so report that one.
        }
        throw error;
      }
    });
  }
  // `define` mounts a headless form.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return adaptHeadless(instance.form as HeadlessForm<unknown, unknown>);
}

/** See `createForms`. */
export function createFormsRuntime(options: RuntimeOptions = {}) {
  // The parts of the field types and fieldsets, so a store whose plugins have no hooks gets the hooks a part with none of its own needs.
  const known: Part[] = Object.values(options.fields ?? {}).flatMap((entry) => ("parts" in entry ? entry.parts : []));
  const core = createFormsCore({ ...options, "~parts": known });
  const scopeOf = scopeCache(options.fields ?? {});

  // `config` is a definition config, or a function of per-form options that returns one.
  const define = (config: object, ...parts: readonly Part[]) => {
    // `SolidForms.define` checks the config's and the parts' types. Here they pass through to core with them erased.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const definition = core.define(config as never, ...(parts as never[])) as unknown as RuntimeDefinition;
    // A function config takes per-form options, so `createForm`'s argument after the definition is those options.
    const takesOptions = typeof config === "function";

    makers.set(definition, (args) => {
      const [formOptions, settingsArg] = takesOptions ? args : [undefined, args[0]];
      // `CreateFormArgs` types the settings argument.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const settings = (settingsArg ?? {}) as RuntimeSettings;
      const store = definition.createStore(formOptions, { id: settings.id ?? createUniqueId(), plugins: settings.plugins });
      const form = buildForm({
        store,
        scope: scopeOf(store.root),
        focusOnInvalid: settings.focusOnInvalid ?? options.focusOnInvalid ?? true,
      });
      madeFrom.set(form, definition);
      madeBy.set(form, forms);
      return form;
    });
    return definition;
  };

  /**
   * A fieldset is a token whose `scope` is `forms.scope`, typed to the shape,
   * after attaching its parts. Its first argument is its schema, or its
   * first part when it has no schema.
   */
  const fieldset = (first?: object, ...rest: readonly (Part | readonly Part[])[]) => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const parts = (first === undefined || "~standard" in first ? rest : [first as Part, ...rest]).flat();
    known.push(...parts);
    return {
      scope(handle: RuntimeHandle) {
        attach(handle, parts, true);
        return scopeOf(handle);
      },
      at: (name: string) => pin(parts, name),
    };
  };

  const forms = { define, scope: (handle: RuntimeHandle) => scopeOf(handle), fieldset };
  return forms;
}
