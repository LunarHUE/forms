import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, expect, it } from "vitest";

import { serveFolder } from "./comparison-previews";

let root: string;
let folder: string;
let server: ViteDevServer;

/** Replaces a scenario the way comparisons/scripts/build.ts does. */
function build(scenario: string, hash: string) {
  rmSync(join(folder, scenario), { recursive: true, force: true });
  mkdirSync(join(folder, scenario, "assets"), { recursive: true });
  writeFileSync(join(folder, scenario, "index.html"), hash);
  writeFileSync(join(folder, scenario, `assets/index-${hash}.js`), hash);
}

async function get(path: string) {
  const response = await fetch(new URL(path, server.resolvedUrls?.local[0]));
  return { status: response.status, type: response.headers.get("content-type"), body: await response.text() };
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "comparison-previews-"));
  folder = join(root, "public/comparisons");
  build("login", "0");
  server = await createServer({
    configFile: false,
    root,
    appType: "custom",
    logLevel: "silent",
    server: { host: "127.0.0.1", port: 0 },
    plugins: [
      {
        name: "previews",
        configureServer: ({ middlewares }) => void middlewares.use("/comparisons", serveFolder(folder)),
      },
    ],
  });
  await server.listen();
});

afterEach(async () => {
  await server.close();
  rmSync(root, { recursive: true, force: true });
});

it("serves each rebuild at once, new scenarios included, and drops old files", async () => {
  for (const hash of ["1", "2", "3"]) {
    for (const scenario of ["login", "invoice"]) {
      build(scenario, hash);
      expect(await get(`/comparisons/${scenario}/index.html`)).toEqual({
        status: 200,
        type: "text/html;charset=utf-8",
        body: hash,
      });
      expect(await get(`/comparisons/${scenario}/assets/index-${hash}.js?v=1`)).toEqual({
        status: 200,
        type: "text/javascript;charset=utf-8",
        body: hash,
      });
    }
    expect((await get(`/comparisons/login/assets/index-${Number(hash) - 1}.js`)).status).not.toBe(200);
  }
});

it("serves nothing outside the folder", async () => {
  writeFileSync(join(root, "public/outside.json"), "{}");
  expect((await get("/comparisons/..%2foutside.json")).status).toBe(404);
  expect((await get("/comparisons/login")).status).toBe(404);
});
