// Counts the type instantiations tsc makes for forms written against the built
// packages, imported by their public names. It has no limits. It fails only
// when a fixture doesn't compile or a count can't be trusted. Build first:
//
//   bun run build && bun benchmarks/typescript/run.ts
//
// --json prints the same results as JSON, for saving and comparing.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(dirname(here));
const tsc = join(root, "node_modules", ".bin", "tsc");

const control = "imports";
const fixtures = [control, "defaults", "defaults-registered", "large", "large-registered"] as const;

// What an app installs: package name to its folder under the repo root. React
// comes from the adapter's own folder, so one copy of its types is loaded.
const links: Readonly<Record<string, string>> = {
  "@lunarhue/forms-react": "packages/react",
  react: "packages/react/node_modules/react",
  "@types/react": "packages/react/node_modules/@types/react",
};

const compilerOptions = {
  target: "es2022",
  lib: ["es2022", "dom", "dom.iterable"],
  module: "preserve",
  moduleResolution: "bundler",
  jsx: "react-jsx",
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  skipLibCheck: true,
  types: [],
  noEmit: true,
};

interface Counts {
  readonly files: number;
  readonly types: number;
  readonly instantiations: number;
}

interface Result extends Counts {
  readonly fixture: string;
  readonly checkSeconds: number;
  /** Instantiations beyond the control's. */
  readonly added: number;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function run(cwd: string, args: readonly string[]): string {
  const { error, status, stdout, stderr } = spawnSync(tsc, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (error !== undefined) fail(`Could not run tsc: ${error.message}`);
  if (status !== 0) fail(`tsc ${args.join(" ")} failed:\n${stdout}${stderr}`.trim());
  return stdout;
}

/** One number from --extendedDiagnostics, such as `Instantiations:  1234`. */
function read(output: string, label: string): number {
  const found = new RegExp(`^${label}:\\s+([\\d.]+)`, "m").exec(output)?.[1];
  if (found === undefined) fail(`tsc printed no "${label}":\n${output}`);
  return Number(found);
}

/** The version the root package.json's catalog pins. */
function pinnedVersion(): string {
  const pinned = /"typescript": "(\d[^"]*)"/.exec(readFileSync(join(root, "package.json"), "utf8"))?.[1];
  return pinned ?? fail("The root package.json pins no exact typescript version in its catalog.");
}

function measure(dir: string, fixture: string): Omit<Result, "added"> {
  const project = `tsconfig.${fixture}.json`;
  writeFileSync(join(dir, project), JSON.stringify({ compilerOptions, files: [`${fixture}.tsx`] }));

  // The package has to resolve to its built declarations, never its source.
  const built = realpathSync(join(root, "packages"));
  const loaded = run(dir, ["-p", project, "--listFilesOnly"])
    .split("\n")
    .filter((file) => file.startsWith(`${built}/`) && !file.includes("/node_modules/"));
  const source = loaded.find((file) => !file.includes("/dist/"));
  if (source !== undefined) fail(`${fixture} read ${source}, which is not build output.`);
  if (loaded.length === 0) fail(`${fixture} loaded no declarations from ${built}.`);

  // With several checkers, the counts depend on how files are split between them.
  const check = () => {
    const output = run(dir, ["-p", project, "--singleThreaded", "--extendedDiagnostics"]);
    const counts: Counts = {
      files: read(output, "Files"),
      types: read(output, "Types"),
      instantiations: read(output, "Instantiations"),
    };
    return { counts, checkSeconds: read(output, "Check time") };
  };
  const first = check();
  const second = check();
  if (JSON.stringify(first.counts) !== JSON.stringify(second.counts)) {
    fail(`${fixture} counted differently in two runs: ${JSON.stringify(first.counts)} and ${JSON.stringify(second.counts)}.`);
  }
  return { fixture, ...first.counts, checkSeconds: Math.min(first.checkSeconds, second.checkSeconds) };
}

if (!existsSync(tsc)) fail("Run `bun install` first.");
if (!existsSync(join(root, "packages/react/dist/esm/index.d.ts"))) fail("Run `bun run build` first.");

const typescript = /\d\S*/.exec(run(root, ["--version"]))?.[0];
const pinned = pinnedVersion();
if (typescript !== pinned) fail(`tsc is ${typescript}, and package.json pins ${pinned}. Run \`bun install\`.`);

// Outside the repo, so nothing resolves through the workspace's own node_modules.
const dir = mkdtempSync(join(tmpdir(), "forms-types-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

cpSync(join(here, "fixtures"), dir, { recursive: true });
writeFileSync(join(dir, "package.json"), JSON.stringify({ type: "module" }));
for (const [name, target] of Object.entries(links)) {
  const path = join(dir, "node_modules", name);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(join(root, target), path, "dir");
}

const measured = fixtures.map((fixture) => measure(dir, fixture));
const base = measured.find(({ fixture }) => fixture === control)?.instantiations ?? 0;
const results: readonly Result[] = measured.map((result) => ({ ...result, added: result.instantiations - base }));

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ typescript, compilerOptions, results }, null, 2));
} else {
  console.log(`TypeScript ${typescript}\n`);
  console.log(`| Fixture | Files | Types | Instantiations | Over ${control} | Check time |`);
  console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const { fixture, files, types, instantiations, added, checkSeconds } of results) {
    console.log(`| ${fixture} | ${files} | ${types} | ${instantiations} | ${added} | ${checkSeconds.toFixed(3)}s |`);
  }
}
