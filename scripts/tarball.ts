// Builds the tarball of one package, as the release publishes it. `pack.ts` packs a release
// with it and `check-packed.ts` loads what it packs. Build the packages first.
//
// `npm pack` ships `workspace:` and `catalog:` versions as they are, and npm can't install
// those. `bun pm pack` swaps them for real ranges, but on an NFS mount its file walk silently
// skips files (most of the .d.ts files, in our pods). So a tarball takes its file list from
// npm, its package.json from Bun, and drops the `@lunarhue/source` export condition from that
// package.json.
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { withoutCondition } from "./manifest.js";
import { fileDiff, parsePackList, tarPaths } from "./pack-list.js";

export const root = dirname(dirname(fileURLToPath(import.meta.url)));

// The workspace resolves packages to src/ through this export condition. src/ isn't in the
// tarball, so a consumer who sets the condition would import files that don't exist.
const sourceCondition = "@lunarhue/source";

export function run(command: string, args: readonly string[], cwd: string): string {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status ?? result.signal ?? "no status"}.`);
  }
  return result.stdout;
}

/** The parts of a package.json this script reads. */
export interface Manifest {
  readonly name?: string;
  readonly version?: string;
}

export function parseManifest(text: string): Manifest {
  // A package.json is JSON of this shape, or a superset of it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return JSON.parse(text) as Manifest;
}

/** Package name to directory. Every published package lives under packages/. */
export function packageDirs(): Map<string, string> {
  const base = join(root, "packages");
  const dirs = new Map<string, string>();
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const file = join(base, entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(file)) continue;
    const { name } = parseManifest(readFileSync(file, "utf8"));
    if (name !== undefined) dirs.set(name, dirname(file));
  }
  return dirs;
}

/**
 * Writes the tarball for the package in `dir` into `packagesDir`: npm's file list, Bun's
 * package.json without the source condition. Bun 1.4 ignores `publishConfig.exports`, so the
 * condition can't be dropped through package.json; editing the repo's copy and restoring it
 * after would leave the worktree dirty if the process died in between.
 */
export function buildTarball(dir: string, packagesDir: string): string {
  // Staged outside the repo: a crash midway leaves only a stray temp directory.
  const temp = mkdtempSync(join(tmpdir(), "forms-pack-"));
  try {
    // Bun's tarball is only read for its package.json, where the versions are resolved.
    const output = run("bun", ["pm", "pack", "--destination", temp, "--quiet"], dir);
    const name = basename(output.trim().split("\n").at(-1) ?? "");
    const bunManifest = run("tar", ["-xzOf", join(temp, name), "package/package.json"], root);

    const files = parsePackList(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], dir));
    const staging = join(temp, "package");
    for (const file of files) {
      const source = join(dir, file.path);
      if (!existsSync(source)) throw new Error(`npm would pack ${file.path}, but ${source} doesn't exist.`);
      const target = join(staging, file.path);
      mkdirSync(dirname(target), { recursive: true });
      if (file.path === "package.json") writeFileSync(target, withoutCondition(bunManifest, sourceCondition));
      else copyFileSync(source, target);
      chmodSync(target, file.mode);
    }
    const list = join(temp, "files.txt");
    writeFileSync(list, files.map((file) => `package/${file.path}\n`).join(""));

    const tarball = join(packagesDir, name);
    // Root-owned and dated 1985-10-26 like the entries npm and Bun write, so the runner's user
    // doesn't ship and the same files give the same tarball.
    run(
      "tar",
      ["-czf", tarball, "--owner=0", "--group=0", "--numeric-owner", "--mtime=@499162500", "-C", temp, "-T", list],
      root,
    );
    // The check that would have caught Bun dropping files.
    const diff = fileDiff(
      files.map((file) => file.path),
      tarPaths(run("tar", ["-tzf", tarball], root)),
    );
    if (diff.length > 0) throw new Error(`${name} doesn't hold the files npm lists:\n${diff.join("\n")}`);
    return tarball;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
