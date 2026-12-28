// Build every module independently so a shared chunk can't hide its cost.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");
const check = process.argv.includes("--check");
const reports = new Map<string, string>();

function report(folder: string, rows: string[]) {
  const path = join(folder, "README.md");
  const original = readFileSync(path, "utf8");
  const section = /<!-- bundle:start -->[\s\S]*?<!-- bundle:end -->/;
  if (!section.test(original)) throw new Error("Missing bundle markers in " + path);
  const content = ["<!-- bundle:start -->", ...rows, "<!-- bundle:end -->"].join("\n");
  const next = original.replace(section, content);
  if (next !== original) reports.set(path, next);
}

async function measure(framework: string, folder: string) {
  const isSolid = framework === "solid";
  const output = await build({
    configFile: false,
    logLevel: "silent",
    plugins: isSolid ? solid({ exclude: [/\/node_modules\//] }) : [],
    build: {
      write: false,
      target: "es2020",
      minify: true,
      rolldownOptions: {
        input: join(folder, "example.tsx"),
        preserveEntrySignatures: "strict",
        external: isSolid ? [/^(solid-js|@solidjs\/web)(\/|$)/] : [/^react(-dom)?(\/|$)/],
      },
    },
  });
  if (Array.isArray(output) || !("output" in output)) throw new Error("Expected one build for " + folder);
  const chunks = output.output.filter((item) => item.type === "chunk");
  if (!chunks.some((chunk) => chunk.isEntry && chunk.exports.includes("Example"))) {
    throw new Error("Missing named Example export in " + folder);
  }
  const sizes = { minified: 0, gzip: 0, brotli: 0 };
  for (const chunk of chunks) {
    for (const id of chunk.moduleIds) {
      if (id.startsWith(root + sep) && !id.startsWith(folder + sep) && !id.includes("/node_modules/")) {
        throw new Error(folder + " imports another example: " + id);
      }
    }
    sizes.minified += Buffer.byteLength(chunk.code);
    sizes.gzip += gzipSync(chunk.code).length;
    sizes.brotli += brotliCompressSync(chunk.code).length;
  }
  return sizes;
}

const summary = ["| Example | Minified | Gzip | Brotli |", "| --- | ---: | ---: | ---: |"];
for (const framework of ["react", "solid"]) {
  const path = join(root, framework);
  const folders = readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).toSorted();
  for (const name of folders) {
    const folder = join(path, name);
    const { minified, gzip, brotli } = await measure(framework, folder);
    const sizes = [minified, gzip, brotli].map((size) => size.toLocaleString("en-US") + " B").join(" | ");
    const label = framework + "/" + name;
    const excluded = framework === "react" ? "React and React DOM" : "Solid and its web runtime";
    report(folder, [
      "| Minified | Gzip | Brotli |",
      "| ---: | ---: | ---: |",
      "| " + sizes + " |",
      "",
      "Production JavaScript for this entire example, excluding " + excluded + ".",
    ]);
    summary.push("| [" + label + "](./" + label + "/) | " + sizes + " |");
    console.log(label, sizes);
  }
}
report(root, summary);
// Wait for all builds to succeed before updating any file.
for (const [path, content] of reports) {
  if (check) console.log("Size report differs:", path);
  else writeFileSync(path, content);
}
