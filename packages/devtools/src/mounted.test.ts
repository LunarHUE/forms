import { createFormsCore } from "@lunarhue/forms-core";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
// Relative, because core doesn't export the 0.3 form yet.
import { defineForm } from "../../core/src/define/definition.js";
import { mountForm } from "../../core/src/define/headless.js";
import { pipe } from "../../core/src/define/pipe.js";
import { connection } from "../../core/src/features/connection.js";
import { feature } from "../../core/src/features/feature.js";
import { history } from "../../core/src/features/history.js";
import { journal } from "../../core/src/features/journal.js";
import { createSubmissionEngine as engine } from "../../core/src/submission/engine.js";
import { type Hook, hookKey, logCap, type MountedEntry, type MountedTransaction } from "./hook.js";
import { devtools, syncDevtools } from "./index.js";
import { mountedDevtools } from "./mounted.js";

const panel = vi.hoisted(() => ({ mounted: 0 }));

vi.mock("./panel.js", () => ({
  mount: () => {
    panel.mounted++;
    return () => { panel.mounted--; };
  },
}));

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const page = globalThis as { [hookKey]?: Hook };

const entries = (): MountedEntry[] => [...(page[hookKey]?.mounted?.values() ?? [])];

function only(): MountedEntry {
  const [entry, ...rest] = entries();
  if (!entry || rest.length > 0) throw new Error(`Expected one mounted form, not ${entries().length}.`);
  return entry;
}

/** Lets the panel's dynamic import settle. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const logForm = feature(mountedDevtools);

interface Values {
  name: string;
  email: string;
}

function mounted(options?: Parameters<typeof mountedDevtools.setup>[2], onSubmit: (values: Values) => unknown = () => "done") {
  const { form, dispose } = mountForm({
    definition: defineForm({ defaultValues: { name: "", email: "" }, onSubmit }),
    engine,
    features: (plan, made) => pipe(plan, journal(), connection(), history(made), logForm(made, options)),
  });
  onTestFinished(dispose);
  return { form, dispose };
}

const names = (entry: MountedEntry) => entry.transactions.items.map(({ transaction }) => transaction.patches.find(({ member }) => member === "values")?.after);
const statuses = (entry: MountedEntry) => entry.submissions.items.map(({ status }) => status);

beforeEach(() => {
  delete page[hookKey];
});

afterEach(async () => {
  await settle();
});

describe("registration", () => {
  it("touches no global until the form connects", () => {
    const enabled = vi.fn<() => boolean>(() => true);
    const { form } = mounted({ enabled });
    form.field("name").setValue("Ada");
    expect(page[hookKey]).toBeUndefined();
    expect(enabled).not.toHaveBeenCalled();
    form.connection.connect();
    expect(only().form.get()).toBe(form.get());
  });

  it("keeps mounted forms apart from 0.2 forms, under ids of their own", () => {
    const store = createFormsCore({ plugins: [devtools()] }).define({ defaultValues: { name: "" } }).createStore();
    const off = store.subscribeForm(() => {});
    onTestFinished(off);
    mounted().form.connection.connect();
    mounted().form.connection.connect();
    const hook = page[hookKey];
    expect([...(hook?.forms.values() ?? [])].map((entry) => entry.store)).toEqual([store]);
    expect(entries()).toHaveLength(2);
    expect(new Set([...(hook?.forms.keys() ?? []), ...(hook?.mounted?.keys() ?? [])]).size).toBe(3);
  });

  it("tells the hook's subscribers when a form comes and goes, not on writes", () => {
    mounted().form.connection.connect();
    const listener = vi.fn<() => void>();
    page[hookKey]?.subscribe(listener);
    const { form } = mounted();
    form.connection.connect();
    expect(listener).toHaveBeenCalledTimes(1);
    form.field("name").setValue("Ada");
    expect(listener).toHaveBeenCalledTimes(1);
    form.connection.disconnect();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("joins a hook that knows no mounted forms", () => {
    const store = createFormsCore({ plugins: [devtools()] }).define({ defaultValues: { name: "" } }).createStore();
    onTestFinished(store.subscribeForm(() => {}));
    expect(page[hookKey]?.mounted).toBeUndefined();
    mounted().form.connection.connect();
    expect(entries()).toHaveLength(1);
  });

  it("shares the hook with another copy of the package", async () => {
    for (let copy = 0; copy < 2; copy++) {
      // Each copy counts from the start, so the second has to skip the first one's id.
      vi.resetModules();
      const { mountedDevtools: copied } = await import("./mounted.js");
      const { form, dispose } = mountForm({
        definition: defineForm({ defaultValues: { name: "" }, onSubmit: () => {} }),
        engine,
        features: (plan, made) => pipe(plan, journal(), connection(), feature(copied)(made)),
      });
      onTestFinished(dispose);
      form.connection.connect();
    }
    expect(entries()).toHaveLength(2);
  });

  it("leaves nothing behind when enabled throws on connect", () => {
    let broken = true;
    const { form } = mounted({
      enabled: () => {
        if (broken) throw new Error("no flag");
        return true;
      },
    });
    expect(() => { form.connection.connect(); }).toThrow("no flag");
    expect(entries()).toEqual([]);
    form.field("name").setValue("Ada");
    broken = false;
    form.connection.connect();
    form.field("name").setValue("Lin");
    expect(names(only())).toEqual(["Lin"]);
  });
});

describe("the log", () => {
  it("has one item for each transaction, as the journal delivered it", () => {
    const { form } = mounted();
    form.connection.connect();
    const delivered: unknown[] = [];
    form.journal.subscribe((transaction) => { delivered.push(transaction); });
    form.run(() => {
      form.field("name").setValue("Ada");
      form.field("email").setValue("ada@x");
    });
    form.history.undo();
    const { items } = only().transactions;
    expect(items.map(({ transaction }) => transaction)).toEqual(delivered);
    expect(items.map(({ seq }) => seq)).toEqual([1, 2]);
    expect(items[0]?.transaction.patches).toContainEqual({ member: "values", key: "email", before: "", after: "ada@x" });
    expect(items.map(({ transaction }) => transaction.origin !== undefined)).toEqual([false, true]);
  });

  it("logs nothing for a run that throws", () => {
    const { form } = mounted();
    form.connection.connect();
    const failed = () => form.run(() => {
      form.field("name").setValue("Ada");
      throw new Error("undo");
    });
    expect(failed).toThrow("undo");
    expect(only().transactions.items).toEqual([]);
  });

  it("keeps the newest transactions up to the cap", () => {
    const { form } = mounted();
    form.connection.connect();
    for (let index = 1; index <= logCap + 2; index++) form.field("name").setValue(String(index));
    const { items } = only().transactions;
    expect(items).toHaveLength(logCap);
    expect(items[0]?.seq).toBe(3);
    expect(names(only())[logCap - 1]).toBe(String(logCap + 2));
  });

  it("keeps the newest submissions up to the cap", async () => {
    const { form } = mounted();
    form.connection.connect();
    for (let index = 0; index <= logCap; index++) await form.submit();
    expect(only().submissions.items).toHaveLength(logCap);
    expect(only().submissions.items[0]?.seq).toBe(2);
  });

  it("logs how each submission ended", async () => {
    const onSubmit = vi.fn<() => Promise<unknown>>().mockResolvedValueOnce("done").mockRejectedValueOnce(new Error("offline")).mockResolvedValue("done");
    const { form } = mounted({}, onSubmit);
    form.connection.connect();
    await form.submit();
    await form.submit();
    const running = form.submit();
    expect(statuses(only())).toEqual(["succeeded", "failed", "open"]);
    form.reset();
    await running;
    expect(statuses(only())).toEqual(["succeeded", "failed", "aborted"]);
  });

  it("says so when a listener submitted again before the log got the outcome", async () => {
    let again = true;
    const { form, dispose } = mountForm({
      definition: defineForm({ defaultValues: { name: "" }, onSubmit: () => "done" }),
      engine,
      features: (plan, made) => {
        // Before the devtools' own listener.
        made.status.subscribe(({ status }) => {
          if (status !== "succeeded" || !again) return;
          again = false;
          void made.submit();
        });
        return pipe(plan, journal(), connection(), logForm(made));
      },
    });
    onTestFinished(dispose);
    form.connection.connect();
    await form.submit();
    await settle();
    expect(statuses(only())).toEqual(["unseen", "succeeded"]);
  });

  it("stops and clears when enabled reads false, on a write or on syncDevtools", async () => {
    let on = true;
    const { form } = mounted({ enabled: () => on });
    const other = mounted().form;
    form.connection.connect();
    other.connection.connect();
    const [entry, kept] = entries();
    form.field("name").setValue("Ada");
    other.field("name").setValue("Ada");
    await form.submit();
    on = false;
    syncDevtools();
    expect(entry?.transactions.items).toEqual([]);
    expect(entry?.submissions.items).toEqual([]);
    expect(kept?.transactions.items).toHaveLength(1);
    form.field("name").setValue("Lin");
    await form.submit();
    expect(entry?.transactions.items).toEqual([]);
    expect(entry?.submissions.items).toEqual([]);
    on = true;
    form.field("name").setValue("Grace");
    expect(entry?.transactions.items).toHaveLength(1);
    on = false;
    form.field("name").setValue("Edsger");
    expect(entry?.transactions.items).toEqual([]);
    expect(entries()).toHaveLength(2);
  });
});

describe("the connection", () => {
  it("unregisters on disconnect, and goes on with the same log on reconnect", () => {
    const { form } = mounted();
    form.connection.connect();
    const entry = only();
    form.field("name").setValue("Ada");
    form.connection.disconnect();
    expect(entries()).toEqual([]);
    form.field("name").setValue("Lin");
    expect(names(entry)).toEqual(["Ada"]);
    form.connection.connect();
    expect(only()).toBe(entry);
    form.field("name").setValue("Grace");
    expect(names(entry)).toEqual(["Ada", "Grace"]);
    // From where the form was, so the skipped edit shows as a gap.
    expect(entry.transactions.items[1]?.transaction.patches).toContainEqual({ member: "values", key: "name", before: "Lin", after: "Grace" });
  });

  it("logs each transaction once after several reconnects", () => {
    const { form } = mounted();
    for (let index = 0; index < 3; index++) {
      form.connection.connect();
      form.connection.connect();
      form.connection.disconnect();
    }
    form.connection.connect();
    form.field("name").setValue("Ada");
    expect(names(only())).toEqual(["Ada"]);
  });

  it("gives a submission its outcome over a disconnect, and logs none that starts then", async () => {
    const { form } = mounted();
    form.connection.connect();
    const entry = only();
    const running = form.submit();
    form.connection.disconnect();
    await running;
    await form.submit();
    expect(statuses(entry)).toEqual(["succeeded"]);
  });

  it("unregisters on dispose, ends the pending submission and doesn't come back", async () => {
    const { form, dispose } = mounted();
    form.connection.connect();
    const entry = only();
    const running = form.submit();
    dispose();
    await running;
    expect(entries()).toEqual([]);
    expect(statuses(entry)).toEqual(["aborted"]);
    form.connection.connect();
    form.field("name").setValue("Ada");
    expect(entries()).toEqual([]);
    expect(entry.transactions.items).toEqual([]);
  });

  it("leaves other forms registered", () => {
    const first = mounted();
    const second = mounted();
    first.form.connection.connect();
    second.form.connection.connect();
    first.dispose();
    second.form.field("name").setValue("Ada");
    expect(names(only())).toEqual(["Ada"]);
  });
});

it("takes any journal and connection with those names", () => {
  const listeners: ((transaction: MountedTransaction) => void)[] = [];
  const ownJournal = feature({ name: "journal", setup: () => ({ subscribe: (listener: (transaction: MountedTransaction) => void) => { listeners.push(listener); return () => {}; } }) });
  const ownConnection = feature({ name: "connection", setup: () => ({ add: (start: () => () => void) => start() }) });
  const { dispose } = mountForm({
    definition: defineForm({ defaultValues: { name: "" }, onSubmit: () => {} }),
    engine,
    features: (plan, made) => pipe(plan, ownJournal(), ownConnection(), logForm(made)),
  });
  onTestFinished(dispose);
  const transaction = { before: {}, after: {}, patches: [] };
  for (const listener of listeners) listener(transaction);
  expect(only().transactions.items[0]?.transaction).toBe(transaction);
});

it("has no panel until a 0.2 form joins the same hook", async () => {
  const { form } = mounted();
  form.connection.connect();
  form.field("name").setValue("Ada");
  await settle();
  expect(page[hookKey]).toMatchObject({ on: false });
  expect(page[hookKey]?.loadPanel).toBeUndefined();
  expect(panel.mounted).toBe(0);
  const store = createFormsCore({ plugins: [devtools()] }).define({ defaultValues: { name: "" } }).createStore();
  const off = store.subscribeForm(() => {});
  await settle();
  expect(panel.mounted).toBe(1);
  off();
  expect(panel.mounted).toBe(0);
  expect(entries()).toHaveLength(1);
});
