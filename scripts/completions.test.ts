// What an editor suggests inside `merge(schema, { ... })`. A type test can't see
// this: a call that suggests nothing compiles just as well.
import { type ChildProcess, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("..", import.meta.url));
const file = `${root}packages/core/src/__tests__/fixtures/merge-completions.ts`;
const uri = pathToFileURL(file).href;
const source = readFileSync(file, "utf8");

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: { readonly items?: readonly unknown[] };
  readonly result?: unknown;
  readonly error?: { readonly message: string };
}

interface Item {
  readonly label: string;
}

/** The part of the language server protocol that this needs. */
class Server {
  readonly #waiting = new Map<number, { readonly resolve: (result: unknown) => void; readonly reject: (error: Error) => void }>();
  readonly #child: ChildProcess;
  #received = Buffer.alloc(0);
  #last = 0;

  constructor() {
    this.#child = spawn(process.execPath, [`${root}node_modules/typescript/lib/tsc.js`, "--lsp", "--stdio"], { stdio: ["pipe", "pipe", "ignore"] });
    this.#child.stdout?.on("data", (chunk: Buffer) => this.#read(chunk));
    this.#child.on("exit", () => {
      for (const { reject } of this.#waiting.values()) reject(new Error("The language server stopped."));
    });
  }

  #read(chunk: Buffer): void {
    this.#received = Buffer.concat([this.#received, chunk]);
    while (true) {
      const end = this.#received.indexOf("\r\n\r\n");
      const length = Number(/Content-Length: (\d+)/.exec(this.#received.subarray(0, end).toString())?.[1]);
      if (end < 0 || this.#received.length < end + 4 + length) return;
      // A message of the protocol.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const message = JSON.parse(this.#received.subarray(end + 4, end + 4 + length).toString()) as Message;
      this.#received = this.#received.subarray(end + 4 + length);
      this.#take(message);
    }
  }

  #take({ id, method, params, result, error }: Message): void {
    if (id === undefined) return;
    // The server asks for its settings and may register for changes.
    if (method) return this.#send({ id, result: method === "workspace/configuration" ? params?.items?.map(() => null) : null });
    const waiting = this.#waiting.get(id);
    this.#waiting.delete(id);
    if (error) waiting?.reject(new Error(error.message));
    else waiting?.resolve(result);
  }

  #send(message: object): void {
    const text = JSON.stringify({ jsonrpc: "2.0", ...message });
    this.#child.stdin?.write(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
  }

  notify(method: string, params: object): void {
    this.#send({ method, params });
  }

  request(method: string, params: object): Promise<unknown> {
    const id = (this.#last += 1);
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#send({ id, method, params });
    });
  }

  close(): void {
    this.#child.kill();
  }
}

let server: Server;
let version = 1;

beforeAll(async () => {
  server = new Server();
  await server.request("initialize", { processId: process.pid, rootUri: pathToFileURL(`${root}packages/core`).href, capabilities: {} });
  server.notify("initialized", {});
  server.notify("textDocument/didOpen", { textDocument: { uri, languageId: "typescript", version, text: source } });
}, 60_000);
afterAll(() => server.close());

/** The names suggested at a marker once the property after it is cut down to `typed`. */
async function suggested(marker: string, typed: string): Promise<readonly string[]> {
  const start = source.indexOf(`/*${marker}*/`) + marker.length + 4;
  const property = 'username: field("")';
  expect(source.startsWith(property, start)).toBe(true);
  const text = source.slice(0, start) + typed + source.slice(start + property.length);
  server.notify("textDocument/didChange", { textDocument: { uri, version: (version += 1) }, contentChanges: [{ text }] });
  const lines = text.slice(0, start + typed.length).split("\n");
  const found = await server.request("textDocument/completion", { textDocument: { uri }, position: { line: lines.length - 1, character: lines.at(-1)?.length ?? 0 } });
  // What the protocol says that a server answers.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const list = found as readonly Item[] | { readonly items: readonly Item[] } | null;
  const items = !list ? [] : "items" in list ? list.items : list;
  // An optional property's label ends in a question mark.
  return items.map(({ label }) => label.replace(/\?$/, "")).toSorted();
}

describe("merge suggests the keys of the schema's input, and nothing else", () => {
  it.each([
    ["first", "", ["email", "seats", "username"]],
    ["first", "user", ["email", "seats", "username"]],
    // Those that the object has already aren't suggested again.
    ["beside", "user", ["seats", "username"]],
    ["before", "user,", ["email", "seats", "username"]],
    ["callback", "user", ["email", "seats", "username"]],
    ["submission", "user", ["email", "seats", "username"]],
    ["valibot", "user", ["email", "username"]],
  ])("at %s, after typing %j", async (marker, typed, names) => {
    expect(await suggested(marker, typed)).toEqual(names);
  }, 60_000);
});
