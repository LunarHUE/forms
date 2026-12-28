// Checks that Node can load the packages as npm would install them. Each consumer is a project
// outside the repo with our tarballs unpacked into its node_modules, so nothing resolves
// through the workspace, its source condition or a bundler. A tarball has to export exactly the
// entries listed in `published`. Each is loaded with `import` and with `require`, both have to
// export the same names, and the adapters then render and submit a form on the server.
//
// Peers are linked from the workspace's own install, so this needs no network. Build first:
//
//   bun run build && bun run check:packed            every consumer
//   bun run check:packed "react 17" "solid 2"        only these
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { buildTarball, packageDirs, root, run } from "./tarball.js";

const legacy = "@lunarhue/react-legacy";
const corePackage = "@lunarhue/forms-core";
const reactPackage = "@lunarhue/forms-react";
const solidPackage = "@lunarhue/forms-solid";

/** Every published package and its public subpaths, besides `./package.json`. */
const published: Readonly<Record<string, readonly string[]>> = {
  [corePackage]: [".", "./adapter", "./native", "./zod", "./valibot"],
  // `./legacy` is what an app aliases `#lunarhue/react` to when its bundler can't set conditions.
  [reactPackage]: [".", "./legacy"],
  [solidPackage]: [".", "./v1"],
};

type Format = "import" | "require";

interface Consumer {
  readonly name: string;
  /** Our packages it installs besides core. */
  readonly packages: readonly string[];
  /** Its peers: package name to folder under the repo root. */
  readonly peers: Readonly<Record<string, string>>;
  /** Entries that don't support these peers, as a consumer writes them. */
  readonly skip?: readonly string[];
  /** A custom condition to run Node with. */
  readonly condition?: string | undefined;
  readonly formats?: readonly Format[] | undefined;
  /** Statements to run after the entries loaded. `load` imports or requires. */
  readonly exercise?: string;
}

// A form with every kind of step, defined from the root entry in `entry`. The first submit
// has to fail its check and the second has to give the handler the edited values.
const defineTeam = (entry: string): string => `
  const forms = await load("${entry}");
  const core = await load("${corePackage}");
  for (const name of Object.keys(core)) assert.equal(forms[name], core[name], name + " isn't core's");
  const required = forms.validate((value) => (value ? undefined : { message: "Required" }));
  const defineTeam = forms.pipe(
    forms.define, forms.withFields, forms.withRows, forms.withTimedValidation(forms.fieldTiming()), forms.withSubmission(),
  );
  const Team = forms.withFeatures(
    defineTeam({
      fields: { name: forms.field("", required), members: forms.each({ email: forms.field("") }) },
      defaultValues: { name: "Ada", members: [{ email: "ada@example.com" }] },
      submitDefaults: { action: "draft" },
      onSubmit: async (values, { intent }) => values.name + " " + values.members.length + " " + intent.action,
    }),
    forms.withHistory(),
  );
  let form, web;
  async function submitTeam() {
    form.field("name").setValue("");
    assert.equal((await form.submit()).status, "invalid");
    form.field("name").setValue("Grace");
    const settled = await form.submit();
    assert.deepEqual([settled.status, settled.result], ["succeeded", "Grace 1 draft"]);
    const button = {};
    web.submitProps({ action: "publish" }).ref(button);
    const target = {};
    web.handleSubmit({ target, currentTarget: target, submitter: button, preventDefault() {} });
    // The default engine joins the attempt that the button started.
    assert.equal((await form.submit()).result, "Grace 1 publish");
    forms.handleSubmit(form, { action: "publish" })({ target, currentTarget: target, preventDefault() {} });
    assert.equal((await form.submit()).result, "Grace 1 publish");
  }
`;

// Reading a field, its pending check and the rows goes through the `useSyncExternalStore` of
// `#lunarhue/react`. react-dom is CommonJS in every version, so both formats require it.
const renderReact = (major: number, condition?: string): string => `
  const { createElement, version } = await load("react");
  assert.equal(version.split(".")[0], "${major}");
  const { renderToString } = require("react-dom/server");
  ${defineTeam(reactPackage)}
  function App() {
    form = forms.useForm(Team);
    const name = form.field("name");
    const members = form.rows("members");
    web = forms.useWebSubmit(form);
    const ref = forms.useTextRef(name);
    const checking = forms.useFieldPending(name);
    const { value } = forms.useFieldState(name);
    return createElement("form", { onSubmit: web.handleSubmit },
      createElement("input", { ref, value, onChange() {} }),
      createElement("output", null, String(checking)),
      forms.useRows(members).map((row) => createElement(Member, { key: row.key, handle: members.field(row, "email") })),
      createElement("button", web.submitProps(), "Save"),
    );
  }
  const Member = ({ handle }) => createElement("p", null, forms.useFieldState(handle).value);
  const html = renderToString(createElement(App));
  for (const part of [/value="Ada"/, /<output[^>]*>false</, /<p[^>]*>ada@example.com</, /<button type="submit"/]) assert.match(html, part);
  await submitTeam();

  if (format === "require") {
    // Rendering can't tell the two modules apart on React 18 and later.
    const inside = createRequire(require.resolve("${reactPackage}/package.json"));
    const hooks = inside.resolve("#lunarhue/react");
    assert.equal(basename(hooks), "${condition === legacy ? "legacy.js" : "react18.js"}");
    assert.equal(inside("./react-runtime.cjs"), inside(hooks));
  }
`;

const renderSolid = (entry: string, web: string): string => `
  const { renderToString } = await load("${web}");
  ${defineTeam(entry)}
  const html = renderToString(() => {
    form = forms.createForm(Team);
    const name = form.field("name");
    const members = form.rows("members");
    const web = forms.createWebSubmit(form);
    assert.equal(web.submitProps().type, "submit");
    assert.equal(typeof forms.createTextRef(name), "function");
    const state = forms.createFieldState(name);
    const checking = forms.createFieldPending(name);
    const rows = forms.createRows(members);
    return [state().value, String(checking()), ...rows().map((row) => forms.createFieldState(members.field(row, "email"))().value)].join(" ");
  });
  assert.match(html, /Ada false ada@example.com/);
  // renderToString disposed its form, which refuses submits from then on.
  const { createRoot } = await load("solid-js");
  form = createRoot(() => {
    const mounted = forms.createForm(Team);
    web = forms.createWebSubmit(mounted);
    return mounted;
  });
  await submitTeam();
`;

function react(major: 16 | 17 | 18 | 19, condition?: string): Consumer {
  const modules = major === 19 ? "packages/react/node_modules" : `packages/react/compat/react-${major}/node_modules`;
  return {
    name: `react ${major}${condition !== undefined && major > 17 ? " legacy" : ""}`,
    packages: [reactPackage],
    peers: { react: `${modules}/react`, "react-dom": `${modules}/react-dom` },
    condition,
    // Node can't find named exports in React 16.8's CommonJS, so `import { useState } from
    // "react"` fails there whoever writes it. Apps on it bundle or use `require`.
    formats: major === 16 ? ["require"] : undefined,
    exercise: renderReact(major, condition),
  };
}

function solid1(version: "1.8" | "1.9"): Consumer {
  return {
    name: `solid ${version}`,
    packages: [solidPackage],
    peers: { "solid-js": `packages/solid/compat/solid-${version}/node_modules/solid-js` },
    // The main entry is for Solid 2.
    skip: [solidPackage],
    exercise: renderSolid(`${solidPackage}/v1`, "solid-js/web"),
  };
}

const consumers: readonly Consumer[] = [
  { name: "core", packages: [], peers: {} },
  ...(["zod", "valibot"] as const).map((peer) => ({
    name: `core with ${peer}`,
    packages: [],
    peers: { [peer]: `packages/core/node_modules/${peer}` },
    exercise: `
      const core = await load("${corePackage}");
      const { ${peer}Reader: reader } = await load("${corePackage}/${peer}");
      const defineForm = core.pipe(core.define, core.withFields, core.withValidation, core.withSchema(reader));
      const lib = await load("${peer}");
      const role = ${peer === "zod" ? 'lib.string().default("user")' : 'lib.optional(lib.string(), "user")'};
      const definition = defineForm({ fields: core.merge(lib.object({ role }), { terms: core.field(true) }), onSubmit: (values) => values });
      assert.deepEqual(definition.resolve().defaultValues, { role: "user", terms: true });
      assert.deepEqual((await definition["~mount"]().form.submit()).result, { role: "user", terms: true });
    `,
  })),
  react(16, legacy),
  react(17, legacy),
  react(18),
  react(19),
  react(19, legacy),
  solid1("1.8"),
  solid1("1.9"),
  {
    name: "solid 2",
    packages: [solidPackage],
    peers: { "solid-js": "packages/solid/node_modules/solid-js", "@solidjs/web": "packages/solid/node_modules/@solidjs/web" },
    skip: [`${solidPackage}/v1`],
    exercise: renderSolid(solidPackage, "@solidjs/web"),
  },
];

/** The packed entries of `name`, as the specifiers a consumer writes. Throws when they aren't the published ones. */
function entries(modules: string, name: string, skip: readonly string[]): string[] {
  // Our own package.json, whose `exports` is always a map of subpaths.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const manifest = JSON.parse(readFileSync(join(modules, name, "package.json"), "utf8")) as { readonly exports: Readonly<Record<string, unknown>> };
  const subpaths = Object.keys(manifest.exports).filter((subpath) => subpath !== "./package.json");
  assert.deepEqual(subpaths.toSorted(), published[name]?.toSorted(), `the subpaths ${name} exports`);
  return subpaths.map((subpath) => name + subpath.slice(1)).filter((specifier) => !skip.includes(specifier));
}

/** The program a consumer runs. It prints the names each entry exports. */
function program(format: Format, specifiers: readonly string[], exercise: string): string {
  const [imports, load] =
    format === "import"
      ? [
          `import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);`,
          "(specifier) => import(specifier)",
        ]
      : [
          `const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { basename } = require("node:path");`,
          "async (specifier) => require(specifier)",
        ];
  return `${imports}
const format = "${format}";
const load = ${load};
async function main() {
  const names = {};
  for (const specifier of ${JSON.stringify(specifiers)}) {
    names[specifier] = Object.keys(await load(specifier)).filter((name) => name !== "__esModule").sort();
    assert.notEqual(names[specifier].length, 0, specifier + " exports nothing");
  }
  ${exercise}
  console.log(JSON.stringify(names));
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
`;
}

// A condition or a module path from the caller's shell would hide what a consumer sees.
const env = { ...process.env };
delete env.NODE_OPTIONS;
delete env.NODE_PATH;

/** Runs `consumer` in `dir` and returns what went wrong, if anything. */
function check(consumer: Consumer, dir: string, tarballs: ReadonlyMap<string, string>): string | undefined {
  const modules = join(dir, "node_modules");
  const installed = [corePackage, ...consumer.packages];
  for (const name of installed) {
    const tarball = tarballs.get(name);
    if (tarball === undefined) throw new Error(`No tarball for ${name}.`);
    const target = join(modules, name);
    mkdirSync(target, { recursive: true });
    run("tar", ["-xzf", tarball, "--strip-components=1", "-C", target], dir);
  }
  for (const [name, path] of Object.entries(consumer.peers)) {
    mkdirSync(dirname(join(modules, name)), { recursive: true });
    // realpathSync throws on a missing peer. A dead link would let Node look further up.
    symlinkSync(realpathSync(join(root, path)), join(modules, name), "dir");
  }

  // Each schema integration must load with only its own peer installed.
  const skip = [...(consumer.skip ?? [])];
  for (const peer of ["zod", "valibot"]) {
    if (!(peer in consumer.peers)) skip.push(`${corePackage}/${peer}`);
  }
  const specifiers = installed.flatMap((name) => entries(modules, name, skip));
  const outputs = new Set<string>();
  for (const format of consumer.formats ?? (["import", "require"] as const)) {
    const file = format === "import" ? "main.mjs" : "main.cjs";
    writeFileSync(join(dir, file), program(format, specifiers, consumer.exercise ?? ""));
    const flags = consumer.condition === undefined ? [] : [`--conditions=${consumer.condition}`];
    const result = spawnSync("node", [...flags, file], { cwd: dir, encoding: "utf8", env });
    if (result.status !== 0) return `${format} failed\n${result.error?.message ?? result.stderr}`;
    outputs.add(result.stdout);
  }
  return outputs.size > 1 ? `import and require export different names\n${[...outputs].join("")}` : undefined;
}

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !consumers.some((consumer) => consumer.name === name));
if (unknown.length > 0) throw new Error(`No consumer named ${unknown.join(", ")}.`);
const selected = consumers.filter(({ name }) => wanted.length === 0 || wanted.includes(name));

const temp = mkdtempSync(join(tmpdir(), "forms-packed-"));
let failed = false;
try {
  const dirs = packageDirs();
  assert.deepEqual([...dirs.keys()].toSorted(), Object.keys(published).toSorted(), "the packages under packages/");
  const tarballs = new Map<string, string>();
  for (const name of new Set([corePackage, ...selected.flatMap(({ packages }) => packages)])) {
    const dir = dirs.get(name);
    if (dir === undefined) throw new Error(`No directory under packages/ holds ${name}.`);
    tarballs.set(name, buildTarball(dir, temp));
  }
  for (const [index, consumer] of selected.entries()) {
    const dir = join(temp, `consumer-${index}`);
    mkdirSync(dir);
    const problem = check(consumer, dir, tarballs);
    if (problem === undefined) console.log(`${consumer.name}: ok`);
    else {
      failed = true;
      console.error(`${consumer.name}: ${problem}`);
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

if (failed) process.exit(1);
