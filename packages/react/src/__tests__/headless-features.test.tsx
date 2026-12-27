import { act, fireEvent, render, screen } from "@testing-library/react";
import { Activity, Component, type ReactNode, Suspense, use, useEffect, useLayoutEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows } from "../../../core/src/define/field-rows.js";
import { fieldTiming } from "../../../core/src/define/field-timing.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { type Connection, connection } from "../../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../../core/src/features/feature.js";
import { each } from "../../../core/src/fields/each.js";
import { field } from "../../../core/src/fields/field.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { useFieldsForm, useFieldState, useHeadlessForm, useSubmitStatus } from "./headless.js";
import { settle } from "./helpers.js";

// Features on the React adapter, with core's real `connection()`.
// Testing Library renders everything here under StrictMode.

/** What the setups and the subscriber did, in order. */
const log: string[] = [];
const listeners = new Set<(name: string) => void>();
const onSubmit = vi.fn<(values: { name: string }) => Promise<string>>();

beforeEach(() => {
  log.length = 0;
  listeners.clear();
  onSubmit.mockReset();
  // Stays pending, so only a cancellation settles a submission.
  onSubmit.mockReturnValue(new Promise(() => {}));
});

/** A source outside React that tells its listeners a name. */
const source = {
  subscribe(listener: (name: string) => void) {
    log.push("start");
    listeners.add(listener);
    return () => {
      log.push("stop");
      listeners.delete(listener);
    };
  },
  send(name: string) {
    for (const listener of listeners) listener(name);
  },
};

/** Passes each name from `source` on while the form is connected, and counts them for the form's whole life. */
const remote = feature({
  name: "remote",
  requires: ["connection"],
  setup({ form, onCleanup }: FeatureContext<{ connection: Connection }>, receive: (name: string) => void) {
    log.push("setup");
    let received = 0;
    onCleanup(
      form.connection.add(() =>
        source.subscribe((name) => {
          received++;
          receive(name);
        }),
      ),
    );
    return { received: () => received };
  },
});

/** Runs `start` as a resource under `name`. Tests use it for resources that throw or submit. */
const resource = feature({
  name: "resource",
  requires: ["connection"],
  setup({ form, onCleanup }: FeatureContext<{ connection: Connection }>, start: () => () => void) {
    onCleanup(form.connection.add(start));
    return {};
  },
});

const contact = defineForm({ defaultValues: { name: "Ada" }, onSubmit });
const engine = createSubmissionEngine;
const nothing = () => () => {};

/** Mounts the form of most tests. `start` is a second resource, after the subscriber. */
function useContact(start: () => () => void = nothing) {
  return useHeadlessForm({
    definition: contact,
    engine,
    features: (plan, form) => pipe(plan, connection(), remote(form.field("name").setValue), resource(start)),
  });
}
type ContactForm = ReturnType<typeof useContact>;

/** Each form that a component committed, in order and without repeats. */
const committed = new Set<ContactForm>();
beforeEach(() => { committed.clear(); });

function current(): ContactForm {
  const form = [...committed].pop();
  if (!form) throw new Error("No form is mounted.");
  return form;
}

interface ContactProps {
  readonly start?: () => () => void;
  readonly children?: ReactNode;
}

function Contact({ start, children }: ContactProps) {
  const form = useContact(start);
  const { value } = useFieldState(form.field("name"));
  const { status } = useSubmitStatus(form);
  useEffect(() => { committed.add(form); }, [form]);
  return (
    <>
      <input aria-label="name" value={value} onChange={(event) => form.field("name").setValue(event.target.value)} />
      <output aria-label="status">{status}</output>
      {children}
    </>
  );
}

/** Shows the error that removed its children. */
class Boundary extends Component<{ readonly children: ReactNode }, { readonly message?: string }> {
  override state: { readonly message?: string } = {};
  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : "unknown" };
  }
  override render() {
    const { message } = this.state;
    return message === undefined ? this.props.children : <p>{message}</p>;
  }
}

const shownName = () => screen.getByLabelText<HTMLInputElement>("name").value;
const type = (value: string) => fireEvent.change(screen.getByLabelText("name"), { target: { value } });
const send = (name: string) => { act(() => { source.send(name); }); };

/** Submits the form and waits until `onSubmit` runs. The settlement is wrapped, so that awaiting this doesn't await it. */
async function submit(form: ContactForm) {
  let settlement: ReturnType<ContactForm["submit"]> | undefined;
  await act(async () => {
    settlement = form.submit();
    await settle();
  });
  return { settlement };
}
const count = (entry: string) => log.filter((logged) => logged === entry).length;
const page = (mode: "visible" | "hidden", children: ReactNode = <Contact />) => <Activity mode={mode}>{children}</Activity>;

describe("a mounted form", () => {
  it("runs one subscription after StrictMode's extra render and effects", () => {
    render(<Contact />);
    // StrictMode drops one of two forms, then disconnects and reconnects the other.
    expect(log).toEqual(["setup", "setup", "start", "stop", "start"]);
    expect(listeners.size).toBe(1);
    send("Grace");
    expect(shownName()).toBe("Grace");
    expect(current().remote.received()).toBe(1);
  });

  it("keeps the form, its handles and its features when it renders again", () => {
    const { rerender } = render(<Contact />);
    const form = current();
    const { remote: api, connection: connected } = form;
    const name = form.field("name");
    log.length = 0;
    type("Grace");
    rerender(<Contact />);
    expect(committed.size).toBe(1);
    expect(current().remote).toBe(api);
    expect(current().connection).toBe(connected);
    expect(current().field("name")).toBe(name);
    expect(log).toEqual([]);
  });

  it("has started its resources before a child's effects", () => {
    const seen: number[] = [];
    function Child() {
      useEffect(() => { seen.push(listeners.size); }, []);
      return null;
    }
    render(<Contact><Child /></Contact>);
    expect(seen).toEqual([1, 1]);
  });

  it("lets a resource submit as it starts", async () => {
    const statuses: Promise<{ readonly status: string }>[] = [];
    const start = () => {
      statuses.push(current().submit());
      return () => {};
    };
    const { rerender } = render(page("visible"));
    act(() => { current().connection.add(start); });
    rerender(page("hidden"));
    rerender(page("visible"));
    await act(settle);
    // Each stop cancelled the submission before it. StrictMode's extra effects add one.
    expect(statuses.length).toBeGreaterThan(1);
    for (const { status } of await Promise.all(statuses.slice(0, -1))) expect(status).toBe("cancelled");
    expect(screen.getByLabelText("status").textContent).toBe("submitting");
  });
});

describe("an Activity", () => {
  it("stops the subscription while hidden and restarts it on the same form", () => {
    const { rerender } = render(page("visible"));
    const form = current();
    const { remote: api } = form;
    const name = form.field("name");
    send("Grace");
    type("Grace H");
    log.length = 0;

    rerender(page("hidden"));
    expect(log).toEqual(["stop"]);
    send("missed");
    expect(form.get().values).toEqual({ name: "Grace H" });

    rerender(page("visible"));
    // StrictMode repeats the effects here too, so one of these replaces the subscription that was stopped.
    expect(count("start")).toBe(count("stop"));
    expect(count("setup")).toBe(0);
    expect(listeners.size).toBe(1);
    expect(committed.size).toBe(1);
    expect(form.remote).toBe(api);
    expect(form.field("name")).toBe(name);
    expect(shownName()).toBe("Grace H");

    send("Joan");
    expect(shownName()).toBe("Joan");
    expect(api.received()).toBe(2);
  });

  it("starts nothing until it first shows the form", () => {
    const { rerender } = render(page("hidden"));
    expect(count("setup")).toBeGreaterThan(0);
    expect(count("start")).toBe(0);
    rerender(page("visible"));
    expect(listeners.size).toBe(1);
  });

  it("starts nothing if it is removed while hidden", () => {
    const { rerender, unmount } = render(page("visible"));
    rerender(page("hidden"));
    log.length = 0;
    unmount();
    expect(log).toEqual([]);
    expect(listeners.size).toBe(0);
  });
});

describe("an unmount", () => {
  it("stops the subscription, and a remount makes a new form", () => {
    const { rerender } = render(<Contact key="first" />);
    const first = current();
    send("Grace");
    log.length = 0;
    rerender(<Contact key="second" />);
    const second = current();
    expect(second).not.toBe(first);
    expect(listeners.size).toBe(1);
    expect(shownName()).toBe("Ada");
    send("Joan");
    expect(first.get().values).toEqual({ name: "Grace" });
    expect(first.remote.received()).toBe(1);
    expect(second.remote.received()).toBe(1);
  });

  it("starts nothing that is added later", () => {
    const { unmount } = render(<Contact />);
    const { connection: disconnected } = current();
    unmount();
    expect(listeners.size).toBe(0);
    const start = vi.fn<() => () => void>(nothing);
    disconnected.add(start);
    expect(start).not.toHaveBeenCalled();
  });

  it("publishes the cancellation before the resources stop, and refuses a submit from them", async () => {
    const late: Promise<{ readonly status: string }>[] = [];
    const { unmount } = render(<Contact />);
    const form = current();
    form.connection.add(() => () => {
      log.push(form.status.get().status);
      late.push(form.submit());
    });
    const submitted = await submit(form);
    log.length = 0;
    unmount();
    expect(log).toEqual(["idle", "stop"]);
    expect(await submitted.settlement).toMatchObject({ status: "cancelled" });
    expect(late).toHaveLength(1);
    expect(await late[0]).toMatchObject({ status: "cancelled" });
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

function Broken(): ReactNode {
  useContact();
  throw new Error("broken");
}

describe("a render that React drops", () => {
  // React needs an awaited `act` around a render that suspends, here and below.
  it("starts nothing when the first render suspends, then one subscription", async () => {
    let show!: (text: string) => void;
    const text = new Promise<string>((resolve) => { show = resolve; });
    function Late() {
      const form = useContact();
      return <p>{`${use(text)} ${form.get().values.name}`}</p>;
    }
    await act(async () => {
      render(<Suspense fallback={<p>loading</p>}><Late /></Suspense>);
      await settle();
    });
    expect(screen.queryByText("loading")).not.toBeNull();
    const dropped = count("setup");
    expect(dropped).toBeGreaterThan(0);
    expect(count("start")).toBe(0);

    await act(async () => {
      show("Hello");
      await settle();
    });
    expect(screen.queryByText("Hello Ada")).not.toBeNull();
    expect(count("setup")).toBeGreaterThan(dropped);
    expect(listeners.size).toBe(1);
  });

  it("starts nothing when the render throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Boundary><Broken /></Boundary>);
    expect(screen.queryByText("broken")).not.toBeNull();
    expect(count("setup")).toBeGreaterThan(0);
    expect(count("start")).toBe(0);
    vi.restoreAllMocks();
  });
});

const never = new Promise<string>(() => {});
const Waiting = () => <p>{use(never)}</p>;
const suspending = (waiting: boolean) => (
  <Suspense fallback={<p>loading</p>}>
    <Contact />
    {waiting && <Waiting />}
  </Suspense>
);

describe("a Suspense fallback", () => {
  it("leaves the subscription and the submission running", async () => {
    const { rerender, unmount } = render(suspending(false));
    const form = current();
    const submitted = await submit(form);
    log.length = 0;
    await act(async () => {
      rerender(suspending(true));
      await settle();
    });
    expect(screen.queryByText("loading")).not.toBeNull();
    expect(log).toEqual([]);
    expect(form.status.get().status).toBe("submitting");
    await act(async () => {
      source.send("Grace");
      await settle();
    });
    expect(form.get().values).toEqual({ name: "Grace" });

    unmount();
    expect(listeners.size).toBe(0);
    expect(await submitted.settlement).toMatchObject({ status: "cancelled" });
  });
});

function offline(): never {
  throw new Error("offline");
}

interface EarlyProps {
  readonly form: ContactForm;
  readonly onForm: (form: ContactForm) => void;
}

/** Calls `onForm` in a child's layout effect, which runs before the form connects. */
function Early({ form, onForm }: EarlyProps) {
  useLayoutEffect(() => onForm(form), [form, onForm]);
  return null;
}

function Failing({ onForm }: Pick<EarlyProps, "onForm">) {
  return <Early form={useContact(offline)} onForm={onForm} />;
}

function Sibling() {
  useLayoutEffect(() => { throw new Error("sibling"); }, []);
  return null;
}

describe("a failure", () => {
  it("in a resource's stop still stops the others and cancels the submission", async () => {
    const { unmount } = render(<Contact />);
    const form = current();
    form.connection.add(() => () => { throw new Error("stuck"); });
    const submitted = await submit(form);
    expect(unmount).toThrow("stuck");
    expect(listeners.size).toBe(0);
    expect(await submitted.settlement).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("in a status listener still stops the resources", async () => {
    const { unmount } = render(<Contact />);
    const form = current();
    const submitted = await submit(form);
    form.status.subscribe(() => { throw new Error("listener"); });
    expect(unmount).toThrow("listener");
    expect(listeners.size).toBe(0);
    expect(await submitted.settlement).toMatchObject({ status: "cancelled" });
  });

  it("in a resource's start stops the earlier ones and reaches the error boundary", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let form: ContactForm | undefined;
    const submitted: Promise<{ readonly status: string }>[] = [];
    // The submission is pending when the form then fails to connect.
    function early(made: ContactForm) {
      form = made;
      submitted.push(made.submit());
    }
    render(<Boundary><Failing onForm={early} /></Boundary>);
    expect(screen.queryByText("offline")).not.toBeNull();
    expect(count("start")).toBeGreaterThan(0);
    expect(count("stop")).toBe(count("start"));
    expect(submitted.length).toBeGreaterThan(0);
    for (const { status } of await Promise.all(submitted)) expect(status).toBe("cancelled");
    expect(await form?.submit()).toMatchObject({ status: "cancelled" });
    vi.restoreAllMocks();
  });

  it("in a sibling's layout effect stops what had started", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Boundary><Contact /><Sibling /></Boundary>);
    expect(screen.queryByText("sibling")).not.toBeNull();
    expect(count("start")).toBeGreaterThan(0);
    expect(count("stop")).toBe(count("start"));
    vi.restoreAllMocks();
  });
});

describe("features without core's connection", () => {
  it("work without any connection", () => {
    const greeting = feature({ name: "greeting", setup: (_context, name: () => string) => ({ text: () => `Hello ${name()}` }) });
    const seen: string[] = [];
    function Greeting() {
      const form = useHeadlessForm({
        definition: contact,
        engine,
        features: (plan, given) => pipe(plan, greeting(() => given.get().values.name)),
      });
      useEffect(() => { seen.push(form.greeting.text()); }, [form]);
      return null;
    }
    render(<Greeting />).unmount();
    expect(seen).toEqual(["Hello Ada", "Hello Ada"]);
  });

  it("can put a substitute under its name", () => {
    const substitute = feature({
      name: "connection",
      setup: () => ({
        connect: () => { log.push("connect"); },
        disconnect: () => { log.push("disconnect"); },
      }),
    });
    function Substituted() {
      useHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, substitute()) });
      return null;
    }
    const { unmount } = render(<Substituted />);
    expect(log).toEqual(["connect", "disconnect", "connect"]);
    unmount();
    expect(log).toEqual(["connect", "disconnect", "connect", "disconnect"]);
  });
});

describe("useFieldsForm", () => {
  /** The signal of each check that was started. */
  const checks: { readonly value: string; readonly signal: { readonly aborted: boolean } | undefined }[] = [];
  beforeEach(() => { checks.length = 0; });
  const ask = validateAsync((value: string, { signal }) => {
    checks.push({ value, signal });
    return new Promise<undefined>(() => {});
  });
  const team = pipe(defineForm, withFields, withOutput)({
    fields: { title: field("", ask), members: each({ id: field(0), name: field("") }, { keyOf: ({ id }) => id }) },
    defaultValues: { members: [{ id: 1, name: "Ada" }, { id: 2, name: "Bo" }] },
  });
  const timing = fieldTiming({ on: "input" });
  const rows = fieldRows();

  function useTeam() {
    return useFieldsForm({
      definition: team,
      engine,
      rows,
      timing,
      features: (plan, form) => pipe(plan, connection(), remote(form.field("title").setValue)),
    });
  }
  let mounted: ReturnType<typeof useTeam> | undefined;
  function expose(form: ReturnType<typeof useTeam>) {
    mounted = form;
  }
  function Team() {
    const form = useTeam();
    useEffect(() => expose(form), [form]);
    return null;
  }

  it("stops features, timed checks and submissions together, and keeps the rows", () => {
    const { rerender } = render(page("visible", <Team />));
    if (!mounted) throw new Error("No form is mounted.");
    const form = mounted;
    const [title, members] = [form.field("title"), form.rows("members")];
    const [first, second] = members.get().rows;
    if (!first || !second) throw new Error("A row is missing.");

    // What the feature writes is checked, since it got the timed form.
    send("a");
    expect(checks.map(({ value }) => value)).toEqual(["a"]);
    expect(title.pending.get()).toBe(true);

    rerender(page("hidden", <Team />));
    expect(checks[0]?.signal?.aborted).toBe(true);
    expect(title.pending.get()).toBe(false);
    expect(listeners.size).toBe(0);
    members.move(second, 0);
    title.setValue("b");
    expect(checks).toHaveLength(1);

    rerender(page("visible", <Team />));
    expect(mounted).toBe(form);
    expect(form.field("title")).toBe(title);
    expect(form.rows("members")).toBe(members);
    expect(members.get().rows[0]).toBe(second);
    expect(members.get().rows[1]).toBe(first);
    expect(listeners.size).toBe(1);
    // The reconnect checks nothing by itself. The next name does.
    expect(checks).toHaveLength(1);
    send("c");
    expect(title.get().value).toBe("c");
    expect(checks.map(({ value }) => value)).toEqual(["a", "c"]);
    expect(form.remote.received()).toBe(2);
  });

  it("still stops the features when a pending listener throws", () => {
    const { unmount } = render(<Team />);
    send("a");
    mounted?.field("title").pending.subscribe(() => { throw new Error("pending"); });
    expect(unmount).toThrow("pending");
    expect(listeners.size).toBe(0);
    expect(checks.map(({ signal }) => signal?.aborted)).toEqual([true]);
  });
});
