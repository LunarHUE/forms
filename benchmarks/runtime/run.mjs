// Times mount, edit, validate and submit on the built core package and prints
// a report. See README.md. It exits non-zero when a form ends in the wrong
// state, never because of a time.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { cases, sample } from "./cases.mjs";
import { createFixtures } from "./fixtures.mjs";

// Core reads this for its development messages, so set it before the import.
process.env.NODE_ENV = "production";

const WARMUPS = 100;
const SAMPLES = 101;
/** Stores per sample. Small forms need more, so a sample is long next to the clock's resolution. */
const SIZES = { simple: 100, "100 rows": 5 };

const { values: args } = parseArgs({
  options: { package: { type: "string" }, json: { type: "boolean", default: false } },
});

const here = dirname(fileURLToPath(import.meta.url));
const packageDir = args.package === undefined ? resolve(here, "../../packages/core") : resolve(args.package);
const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
// The file `import "@lunarhue/forms-core"` gives a consumer. Reading the
// exports map keeps the benchmark independent of installed workspace links.
const entry = join(packageDir, manifest.exports["."].import.default);
if (!existsSync(entry)) {
  console.error(`${entry} is missing. Build the package first, or pass a built one with --package.`);
  process.exit(1);
}

/** A hash of every ESM file in the build, so two reports show whether they measured the same code. */
function buildHash() {
  const dir = dirname(entry);
  const files = readdirSync(dir, { recursive: true })
    .filter((file) => file.endsWith(".js"))
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file}\0`).update(readFileSync(join(dir, file)));
  return hash.digest("hex").slice(0, 16);
}

const at = (sorted, fraction) => sorted[Math.floor((sorted.length - 1) * fraction)];

const results = [];
for (const fixture of createFixtures(await import(pathToFileURL(entry).href))) {
  const size = SIZES[fixture.name];
  for (const testCase of cases) {
    for (let i = 0; i < WARMUPS; i++) await sample(testCase, fixture, size);
    const times = [];
    for (let i = 0; i < SAMPLES; i++) times.push(((await sample(testCase, fixture, size)) / size) * 1000);
    const sorted = times.toSorted((a, b) => a - b);
    results.push({
      form: fixture.name,
      operation: testCase.name,
      storesPerSample: size,
      medianUs: at(sorted, 0.5),
      p25Us: at(sorted, 0.25),
      p75Us: at(sorted, 0.75),
    });
  }
}

const report = {
  package: `${manifest.name}@${manifest.version}`,
  entry: relative(packageDir, entry),
  buildHash: buildHash(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  cpu: cpus()[0]?.model ?? "unknown",
  warmups: WARMUPS,
  samples: SAMPLES,
  results,
};

if (args.json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${report.package}, ${report.entry}, build ${report.buildHash}`);
  console.log(`Node ${report.node}, ${report.platform}, ${report.cpu}`);
  console.log(`${WARMUPS} warmup and ${SAMPLES} timed samples per case. Microseconds per operation.\n`);
  console.log("| Form | Operation | Median | p25 | p75 |");
  console.log("| --- | --- | ---: | ---: | ---: |");
  for (const { form, operation, medianUs, p25Us, p75Us } of results)
    console.log(`| ${form} | ${operation} | ${medianUs.toFixed(2)} | ${p25Us.toFixed(2)} | ${p75Us.toFixed(2)} |`);
}
