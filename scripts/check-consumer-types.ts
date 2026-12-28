// Checks that a consumer who depends only on one package can type-check the
// declarations tsc writes for its own code. Strict installs (pnpm, Bun
// isolated) don't let that consumer resolve @lunarhue/forms-core, so every
// type its declarations name has to come from the adapter. The adapters
// bundle core's declarations into their own for that (see typesBuild in
// tsdown.base.ts). Solid's two entries must have the same types.
//
// Core's declarations aren't bundled. A type that core doesn't export sits in
// a file its consumers can't import, so emit fails for them with TS2883 where
// an adapter's bundle passes. Handlers that reject are checked against core too.
//
// For each consumer, it links the built packages and their peers into a
// project outside the repo, emits declarations for a small module with
// inferred types, then type-checks them with skipLibCheck off. Build first:
//
//   bun run build && bun run check:consumer-types
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const tsc = join(root, "node_modules", ".bin", "tsc");

interface Consumer {
  readonly name: string;
  readonly source: string;
  // What the consumer installs: package name to its folder under the repo root.
  readonly links: Readonly<Record<string, string>>;
}

// Every step that checks a form.
const validated = (hook: string, fieldHook: string, pendingHook: string) => `
declare const count: StandardSchemaV1<string, number>;
export const required = validate((value: string) => (value ? undefined : { message: "Required" }));
export const free = validateAsync(async (value: string) => (value === "taken" ? { message: "Taken" } : undefined));
export const custom = (_value: string, { source }: { source: string }) => source === "custom";
export const unique = validateRows<{ sku: string }>((rows) => (rows.length > 1 ? { message: "Twice", path: [1, "sku"] } : undefined));
export const username = field("", debounce(300, free));
export const token = field("", submitWhen(["source"], custom), validateWhen(["source"], custom), required);
export const again = field("", validateWith(["username"], (value: string, { username }: { username: string }) => (value === username ? undefined : { message: "Different" })));
export const total = schemaField(count);
export const lines = field(each({ sku: field("", required), count: schemaField(count, "1") }), unique);
export const checkedFields = { source: field(""), username, again, token, total, lines };
export const defineChecked = pipe(define, summary, withFields, withRows, withValidation);
export const defineApp = pipe(define, withFields, withUI({ components: { Save: () => null } }));
export const appForm = defineApp({ fields: { name: field("") }, ui: { components: { Clear: () => null } } });
export const kit = createFormUI({ fields: { Text: (_props: { readonly field: TextFieldView; readonly label: string }) => null }, components: { Send: () => null } });
export interface CodedError { readonly code: number }
export const showText = (view: TextFieldView) => view.errors.map(({ message }) => message);
export const showCheck = (view: CheckboxFieldView) => view.errors[0];
export const showCodes = (view: TextFieldView<CodedError> | CheckboxFieldView<CodedError>) => view.errors.map(({ code }) => code);
export const bindText = (view: TextFieldView<CodedError>) => ({ view, props: textProps(view) });
export const bindCheck = (view: CheckboxFieldView<CodedError>) => ({ view, props: checkboxProps(view) });
export const useApp = () => ${hook}(appForm);
export const useText = () => ${hook}(kitForm).Text;
export const withKit = withUI(kit);
export const defineKit = pipe(define, withFields, withRows, withValidation, withKit);
export const kitForm = defineKit({ fields: { name: field(""), people: each({ address: fieldset({ street: field("") }) }) } });
export const definePlainSubmit = pipe(define, withSubmission<SaveIntent>(), withUI(kit));
export const defineFieldsSubmit = pipe(define, withFields, withSubmission<SaveIntent>(), withUI(kit));
export const defineRowsSubmit = pipe(define, withFields, withRows, withSubmission<SaveIntent>(), withUI(kit));
export const defineCheckedSubmit = pipe(define, withFields, withValidation, withSubmission<SaveIntent>(), withUI(kit));
export const defineSchemaSubmit = pipe(define, withFields, withValidation, withSchema(), withSubmission<SaveIntent>(), withUI(kit));
export const timing = fieldTiming({ on: "input" });
export const defineTimed = pipe(define, withFields, withRows, withTimedValidation(timing));
export const checkedOrder = defineChecked({
  fields: checkedFields,
  defaultValues: { total: "1" },
  onSubmit: async (values) => values.lines.reduce((sum, line) => sum + line.count, values.total),
  summary: (values) => values.total,
});
export const timedOrder = defineTimed((props: { readonly total: string }) => ({
  fields: checkedFields,
  defaultValues: { total: props.total },
  onSubmit: async (values) => values,
}));
declare const account: StandardSchemaV1<{ name: string; seats: string }, { name: string; seats: number }>;
export const schemaOverride = field("1", count);
export const defineSchema = pipe(define, withFields, withValidation, withSchema());
export const defineKnown = pipe(define, summary, withFields, withRows, withTimedValidation(timing), withSchema({ keysOf: (_schema: StandardSchemaV1) => ["name", "seats"], defaultOf: (_schema: typeof count) => ({ value: "1" }) }));
export const mapped = defineSchema({ fields: { schemaOverride, count, token: required(field("")) }, defaultValues: { count: "" } });
export const whole = defineKnown({
  fields: merge(account, { name: username, count, lines }),
  defaultValues: { seats: "1" },
  summary: (values) => values.name,
  onSubmit: async (values) => values.seats + values.count,
});
export const merged = merge(account, { name: username });
export const useMapped = () => ${hook}(mapped);
export const useWhole = () => ${hook}(whole);
export const useFormErrors = () => ${fieldHook}(useWhole().field(""));
export const useWholeLines = () => useWhole().rows("lines");
export const validateWhole = () => useWhole().validate();
export const useChecked = () => ${hook}(checkedOrder);
export const submitChecked = () => useChecked().submit();
export const useTimed = () => ${hook}(timedOrder, { total: "1" });
export const useTimedName = () => useTimed().field("username");
export const useTimedState = () => ${fieldHook}(useTimedName());
export const useTimedPending = () => ${pendingHook}(useTimedName());
export const useTimedLines = () => useTimed().rows("lines");
export const useValidate = () => useTimed().validate;
export const validateStep = () => useTimed().validate(["total", "lines"]);
`;

// Every step that adds a feature to a definition.
const featured = (hook: string) => `
export interface Saved { sku: string }
export declare const saved: StoreBinding<Saved>;
export const storeStep = withStore(saved);
export const ownStoreStep = withStoreRebase(({ store }: { readonly store: StoreBinding<Saved> }) => store);
export const featureSteps = [withHistory(), withPersist("draft"), withRebase()] as const;
export const saving = define((_props: { readonly store: StoreBinding<Saved> }) => ({ defaultValues: { sku: "" }, onSubmit: async (values) => values.sku.length }));
export const storedOrder = withFeatures(saving, storeStep, withHistory(), withPersist(() => "draft"), withRebase());
export const useStored = () => ${hook}(storedOrder, { store: saved });
export const useStoredHistory = () => useStored().history;
export const useStoredRebase = () => useStored().rebase;
export const rebasedOrder = ownStoreStep(saving);
export const withClearSku = withFeature("clearSku", (form: Pick<HeadlessForm<{ sku: string }, unknown>, "field" | "get">) => () => form.field("sku").setValue(""));
export const withValues = <D extends MountableDefinition>(definition: D & CheckFeature<"values", D>) =>
  withFeature<D, "values", () => InputOf<D>>(definition, "values", (form) => () => form.get().values);
export const customOrder = withFeatures(saving, storeStep, withHistory(), withPersist("draft"), withRebase(), withClearSku, withValues);
export const useCustom = () => ${hook}(customOrder, { store: saved });
export const useCustomSku = () => useCustom().values().sku;
export const rebasedLines = withFeatures(timedOrder, withRebase(rebaseRows));
export const rowsStep = withRebase(rebaseRows);
export declare const savedLines: StoreBinding<InputOf<typeof timedOrder>>;
export const storedLines = withStoreRebase(savedLines, { rows: rebaseRows })(timedOrder);
export const undoableOrder = withFeatures(timedOrder, withHistory(10));
export const useUndoable = () => ${hook}(undoableOrder, { total: "1" });
export const useUndoableLines = () => useUndoable().rows("lines");
`;

// What `resolve` returns after each kind of step.
const resolved = `
export const resolvedProfile = profile.resolve();
export const resolveInvite = (email: string) => invite.resolve({ email });
export const resolvedContact = contact.resolve();
export const resolvedTeam = team.resolve();
export const resolvedChecked = checkedOrder.resolve();
export const resolvedWhole = whole.resolve();
export const resolvedPost = post.resolve();
export const resolvedRowErrors = teamSubmission.resolve();
export const resolvedEditor = savedEditor.resolve();
export const saveProfile = resolvedProfile.onSubmit;
export const savePost = resolvedPost.onSubmit;
export const saveLength = (values: { name: string }, { signal }: SubmitContext<{ name: string }, undefined>) => (signal.aborted ? 0 : values.name.length);
export const handled = define({ defaultValues: { name: "" }, onSubmit: saveLength });
`;

/** What an adapter calls its part of the API. */
interface Names {
  readonly hook: string;
  readonly fieldHook: string;
  readonly pendingHook: string;
  readonly textRef: string;
  readonly rowsHook: string;
  readonly webSubmit: string;
}

const everything = (entry: string, { hook, fieldHook, pendingHook, textRef, rowsHook, webSubmit }: Names) => `
import {
  checkboxProps,
  configOption,
  createFormUI,
  debounce,
  define,
  each,
  field,
  fieldset,
  fieldTiming,
  handleSubmit,
  merge,
  ${hook},
  ${fieldHook},
  ${pendingHook},
  ${textRef},
  ${rowsHook},
  ${webSubmit},
  pipe,
  rebaseRows,
  schemaField,
  submitWhen,
  textProps,
  validate,
  validateAsync,
  validateRows,
  validateWhen,
  validateWith,
  webSubmit,
  withEngine,
  createSubmissionEngine,
  latestWins,
  withSubmission,
  withRowErrors,
  withAutosave,
  withBaselineOnSubmit,
  withFeature,
  withFeatures,
  withFields,
  withUI,
  withHistory,
  withPersist,
  withRebase,
  withRows,
  withSchema,
  withStore,
  withStoreRebase,
  withTimedValidation,
  withValidation,
  type CheckFeature,
  type ConfigOption,
  type HeadlessForm,
  type InputOf,
  type MountableDefinition,
  type StandardSchemaV1,
  type StoreBinding,
  type SubmissionEngine,
  type SubmissionHooks,
  type SubmitContext,
  type CheckboxFieldView,
  type TextFieldView,
} from "${entry}";

export interface Summary extends ConfigOption {
  readonly summary: (values: this["~form"]["input"]) => string;
}
export const summary = configOption<Summary>("summary");
export const defineSummary = summary(define);
export const defineContact = withFields(defineSummary);
export const address = fieldset({ street: field(""), city: field("Oslo") });

export const profile = define({ defaultValues: { name: "" }, onSubmit: async (values) => values.name.length });
export const invite = define((props: { readonly email: string }) => ({ defaultValues: { email: props.email } }));
export const summarized = defineSummary({ defaultValues: { name: "" }, summary: (values) => values.name });
export const contact = defineContact({ fields: { name: field(""), address }, summary: (values) => values.address.city });

export const useInvite = (email: string) => ${hook}(invite, { email });
export const useContact = () => ${hook}(contact);
export const useStreet = () => useContact().field("address");
export const readContact = () => useContact().get();
export const readStreet = () => useStreet().get();
export const useStreetState = () => ${fieldHook}(useStreet());
export const usePending = (handle: Parameters<typeof ${pendingHook}>[0]) => ${pendingHook}(handle);
export const useNameRef = () => ${textRef}(${hook}(profile).field("name"));
export const members = each({ id: field(""), name: field("") }, { keyOf: ({ id }) => id });
export const defineRows = withRows(defineContact);
export const team = defineRows({ fields: { members }, summary: (values) => String(values.members.length) });
export const defineSame = pipe(define);
export const defineLabelled = pipe(define, summary);
export const definePiped = pipe(define, summary, withFields);
export const definePipedRows = pipe(definePiped, withRows);
// The first engine has its own signature and the second is typed by the name.
export const ownEngine = <V, O, I, E, R, P>(hooks: SubmissionHooks<V, O, I, E, R, P>) => ({
  submit: async (intent: I) => {
    const snapshot = await hooks.prepare(new AbortController().signal, intent);
    return snapshot ? { status: "cancelled" as const, intent } : { status: "invalid" as const, reason: "validation" as const, intent };
  },
  cancel: () => {},
});
export const namedEngine: SubmissionEngine = (hooks) => ownEngine(hooks);
export const defineOwn = withEngine(ownEngine);
export const defineNamed = pipe(withEngine(namedEngine), withFields);
export const defineOwnRows = pipe(defineOwn, summary, withFields, withRows);
export const own = defineOwn({ defaultValues: { name: "" }, onSubmit: async (values) => values.name.length });
export const useOwn = () => ${hook}(own);
export const crew = definePipedRows({ fields: { members }, summary: (values) => String(values.members.length) });
export const useCrew = () => ${hook}(crew).rows("members");
export const useTeam = () => ${hook}(team);
export const useMembers = () => useTeam().rows("members");
export const useMemberRows = () => ${rowsHook}(useMembers());
export const useFirstName = () => {
  const [row] = useMembers().get().rows;
  return row && ${fieldHook}(useMembers().field(row, "name"));
};
export const groups = each({ id: field(""), members }, { keyOf: ({ id }) => id });
export const club = defineRows({ fields: { groups }, summary: (values) => String(values.groups.length) });
export const useGroups = () => ${hook}(club).rows("groups");
export const useGroupMembers = () => {
  const [row] = useGroups().get().rows;
  return row && useGroups().rows(row, "members");
};
export const submitProfile = () => ${hook}(profile).submit();
export const useProfileSubmit = () => ${webSubmit}(${hook}(profile));
export const useProfileButton = () => useProfileSubmit().submitProps();
export declare const publisher: { readonly submit: (intent: "draft" | "publish") => Promise<void> };
export const usePublish = () => ${webSubmit}(publisher, { fallback: "draft" });
export const publish = webSubmit(publisher, { fallback: "draft" });
export const onPublish = handleSubmit(publisher, "publish");
export const useProfileOnSubmit = () => handleSubmit(${hook}(profile));
export interface SaveIntent { action: "draft" | "publish" }
export const defineTeam = pipe(define, withFields, withRows, withValidation, withSubmission<SaveIntent>(), withRowErrors);
export const defineTeamUI = pipe(defineTeam, withUI({ components: { Save: () => null } }));
export const teamSubmission = defineTeamUI({
  fields: { members: each({ name: field("") }) },
  onSubmit: (_, { reject, intent }) => intent.action === "publish" && reject({ "members.0.name": { message: "Taken" } })?.applied,
});
export const useTeamSubmission = () => ${hook}(teamSubmission).submit({ action: "publish" });
export const useTeamErrorPath = () => ${hook}(teamSubmission).field("members").get().errors[0]?.path;
export const defineAccount = pipe(define, withFields, withValidation, withSchema({ defaultOf: (_schema: typeof account) => ({ value: { name: "" } }) }), withSubmission<SaveIntent>());
export const editAccount = defineAccount({ fields: merge(account), defaultValues: { seats: "1" } });
// @ts-expect-error A submission step must preserve the missing default for seats.
defineAccount({ fields: merge(account) });
export const definePost = pipe(withEngine(latestWins(createSubmissionEngine)), withFields, withValidation, withSubmission<SaveIntent>());
export const post = definePost({
  fields: { title: field("") },
  onSubmit: (values, { intent }) => intent.action === "publish" && values.title.length > 0,
});
export const editor = withFeature(post, "clearTitle", (form) => () => form.field("title").setValue(""));
export const savedEditor = withFeatures(editor, withAutosave({ args: { action: "draft" } }), withBaselineOnSubmit());
export const useAutosave = () => ${hook}(savedEditor).autosave;
export const useAutosaveState = () => useAutosave().status.get();
export const rejectTitle = definePost({
  fields: { title: field("") },
  onSubmit: (_values, { reject }) => reject({ title: { message: "Taken" } }),
});
export const useEditor = () => ${hook}(editor);
export const useEditorButtons = () => ${webSubmit}(useEditor(), { fallback: { action: "draft" } });
export const useClearTitle = () => useEditor().clearTitle;
export const useSavePost = () => useEditor().submit({ action: "publish" });
${validated(hook, fieldHook, pendingHook)}${featured(hook)}${resolved}`;

// Every kind of handler that returns `reject(...)`, whose report is part of the definition's type.
const rejections = (entry: string) => `
import {
  define,
  each,
  field,
  pipe,
  withFeatures,
  withFields,
  withHistory,
  withReject,
  withRowErrors,
  withRows,
  withSchema,
  withSubmission,
  withValidation,
  type RowSubmissionContext,
  type SubmissionContext,
  type SubmittedErrors,
  type SubmittedRowErrors,
} from "${entry}";

const taken = { message: "Taken" };
export interface CodedError { readonly message: string; readonly code: number }
declare const coded: CodedError;
export interface SaveIntent { action: "draft" | "publish" }
export interface Login { email: string }
const fields = { title: field(""), members: each({ email: field("") }) };

export const defineLogin = pipe(define, withReject);
export const always = defineLogin({ defaultValues: { email: "" }, onSubmit: (_, { reject }) => reject({ email: taken }) });
export const login = defineLogin({
  defaultValues: { email: "" },
  onSubmit: async ({ email }, { reject }) => {
    if (!email) return reject({ email: taken });
    return email.length;
  },
});
export const withoutErrors = defineLogin({ defaultValues: { email: "" }, onSubmit: async ({ email }, { reject }) => (email ? undefined : reject()) });
export const withCode = defineLogin((props: { readonly email: string }) => ({
  defaultValues: { email: props.email },
  onSubmit: async ({ email }, { reject }) => (email ? email : reject({ email: coded })),
}));
export const undoable = withFeatures(login, withHistory());
export const resolvedLogin = login.resolve();
export const submitLogin = resolvedLogin.onSubmit;
export const fieldsForm = pipe(define, withFields, withSubmission<SaveIntent>())({ fields, onSubmit: async (values, { reject }) => values.title || reject({ title: taken }) });
export const schemaForm = pipe(define, withFields, withValidation, withSchema(), withReject)({ fields, onSubmit: async (values, { reject }) => values.title || reject({ title: taken }) });
export const team = pipe(define, withFields, withRows, withValidation, withSubmission<SaveIntent>(), withRowErrors)({
  fields,
  onSubmit: async (values, { reject }) => {
    if (!values.title) return reject({ "members.0.email": taken });
    if (values.title === "taken") return reject({ title: coded });
    return values.title;
  },
});
export const submitTeam = team.resolve().onSubmit;

// Handlers and helpers outside a definition.
export const handleLogin = ({ email }: Login, { reject }: SubmissionContext<Login, undefined, undefined>) => (email ? email.length : reject({ email: taken }));
export const handleRows = ({ email }: Login, { reject }: RowSubmissionContext<Login, undefined, undefined>) => (email ? email.length : reject({ email: taken }));
export const rejectOf = ({ reject }: SubmissionContext<Login, undefined, undefined>) => reject;
export const rowRejectOf = ({ reject }: RowSubmissionContext<Login, undefined, undefined>) => reject;
export const refuse = <V extends object>({ reject }: SubmissionContext<V, undefined, undefined>, errors: SubmittedErrors<V>) => reject(errors);
export const refuseRows = <V extends object>({ reject }: RowSubmissionContext<V, undefined, undefined>, errors: SubmittedRowErrors<V>) => reject(errors);
`;

// The reader of a library, whose types are in the declarations of a define function that uses it.
const readers = (entry: string) => `
import { define, field, merge, pipe, validate, withFields, withReject, withSchema, withValidation, type StandardSchemaV1 } from "${entry}";
import { zodReader } from "@lunarhue/forms-core/zod";
import { valibotReader } from "@lunarhue/forms-core/valibot";
import * as v from "valibot";
import { z } from "zod";

const accepted = validate((value: boolean) => (value ? undefined : { message: "Accept the terms" }));
export const userSchema = z.object({ username: z.string().default("guest"), email: z.email(), seats: z.string().transform(Number) }).refine(({ username }) => username !== "root");
export const defineForm = pipe(define, withFields, withValidation, withSchema(zodReader));
export const defineText = pipe(define, withFields, withValidation, withSchema(zodReader, {
  defaultOf: (schema: z.ZodString) => (schema instanceof z.ZodString ? { value: "" } : undefined),
  keysOf: (_schema: StandardSchemaV1, names: readonly string[]) => names,
}));
export const defineReject = pipe(define, withFields, withValidation, withSchema(valibotReader), withReject);
export const userFields = merge(userSchema, { email: field(""), acceptTerms: field(false, accepted) });
export const registration = defineForm({ fields: userFields, defaultValues: { seats: "1" }, onSubmit: (values) => values.seats + Number(values.acceptTerms) });
export const note = defineText({ fields: merge(z.object({ note: z.string() })) });
export const login = defineReject({
  fields: merge(v.object({ email: v.string(), role: v.optional(v.string(), "user") }), { remember: field(false) }),
  defaultValues: { email: "" },
  onSubmit: (values, { reject }) => (values.remember ? values.role : reject({ email: { message: "Taken" } })),
});
export const submitRegistration = registration.resolve().onSubmit;
`;

// `./v1` has the main entry's types, so a definition or form of one entry fits the other.
const sameTypes = `
import type * as Main from "@lunarhue/forms-solid";
import type * as V1 from "@lunarhue/forms-solid/v1";

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const sameTypes: Same<typeof Main, typeof V1> = true;
`;

const ours = (name: string) => ({ [`@lunarhue/forms-${name}`]: `packages/${name}` });
const react = { ...ours("react"), react: "packages/react/node_modules/react", "@types/react": "packages/react/node_modules/@types/react" };
const solid = { ...ours("solid"), "solid-js": "packages/solid/node_modules/solid-js", "@solidjs/web": "packages/solid/node_modules/@solidjs/web" };

const libraries = { valibot: "packages/core/node_modules/valibot", zod: "packages/core/node_modules/zod" };

const reactNames: Names = {
  hook: "useForm",
  fieldHook: "useFieldState",
  pendingHook: "useFieldPending",
  textRef: "useTextRef",
  rowsHook: "useRows",
  webSubmit: "useWebSubmit",
};
const solidNames: Names = {
  hook: "createForm",
  fieldHook: "createFieldState",
  pendingHook: "createFieldPending",
  textRef: "createTextRef",
  rowsHook: "createRows",
  webSubmit: "createWebSubmit",
};

const consumers: readonly Consumer[] = [
  { name: "react", source: everything("@lunarhue/forms-react", reactNames), links: react },
  { name: "solid", source: everything("@lunarhue/forms-solid", solidNames), links: solid },
  { name: "solid/v1", source: everything("@lunarhue/forms-solid/v1", solidNames) + sameTypes, links: solid },
  { name: "core, rejections", source: rejections("@lunarhue/forms-core"), links: ours("core") },
  { name: "core, readers", source: readers("@lunarhue/forms-core"), links: { ...ours("core"), ...libraries } },
  { name: "react, readers", source: readers("@lunarhue/forms-react"), links: { ...react, ...ours("core"), ...libraries } },
  { name: "solid, readers", source: readers("@lunarhue/forms-solid"), links: { ...solid, ...ours("core"), ...libraries } },
  { name: "react, rejections", source: rejections("@lunarhue/forms-react"), links: react },
  { name: "solid, rejections", source: rejections("@lunarhue/forms-solid"), links: solid },
];

const compilerOptions = {
  target: "es2022",
  lib: ["es2022", "dom"],
  module: "preserve",
  moduleResolution: "bundler",
  strict: true,
  skipLibCheck: false,
  types: [],
};

function link(dir: string, name: string, target: string): void {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(target, path, "dir");
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");

function run(cwd: string, project: string): string | undefined {
  try {
    execFileSync(tsc, ["-p", project], { cwd, encoding: "utf8", stdio: "pipe" });
    return undefined;
  } catch (error) {
    // execFileSync's error carries the child's output as strings, given an encoding.
    const thrown = typeof error === "object" && error !== null ? error : {};
    const stdout = "stdout" in thrown ? text(thrown.stdout) : "";
    const stderr = "stderr" in thrown ? text(thrown.stderr) : "";
    return `${stdout}${stderr}`.trim() || String(error);
  }
}

let failed = false;
for (const { name, source, links } of consumers) {
  const dir = mkdtempSync(join(tmpdir(), "forms-consumer-"));
  try {
    for (const [pkg, path] of Object.entries(links)) link(dir, pkg, join(root, path));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
    writeFileSync(join(dir, "index.ts"), source);
    writeFileSync(
      join(dir, "tsconfig.emit.json"),
      JSON.stringify({ compilerOptions: { ...compilerOptions, declaration: true, emitDeclarationOnly: true, outDir: "out" }, files: ["index.ts"] }),
    );
    writeFileSync(join(dir, "tsconfig.check.json"), JSON.stringify({ compilerOptions: { ...compilerOptions, noEmit: true }, files: ["out/index.d.ts"] }));

    const emitted = run(dir, "tsconfig.emit.json");
    const checked = emitted ?? run(dir, "tsconfig.check.json");
    if (checked === undefined) {
      console.log(`${name}: ok`);
      continue;
    }
    failed = true;
    console.error(`${name}: ${emitted === undefined ? "the emitted declarations don't type-check" : "emit failed"}`);
    console.error(checked);
    if (emitted === undefined) console.error(`\nout/index.d.ts:\n${readFileSync(join(dir, "out", "index.d.ts"), "utf8")}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed) process.exit(1);
