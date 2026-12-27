import { createSignal, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { defineForm } from "../../../core/src/define/definition.js";
import { fieldRows } from "../../../core/src/define/field-rows.js";
import { fieldTiming } from "../../../core/src/define/field-timing.js";
import { pipe } from "../../../core/src/define/pipe.js";
import { withFields } from "../../../core/src/define/with-fields.js";
import { withOutput } from "../../../core/src/define/with-output.js";
import { connection, type Connection } from "../../../core/src/features/connection.js";
import { feature, type FeatureContext } from "../../../core/src/features/feature.js";
import { each } from "../../../core/src/fields/each.js";
import { field, validate } from "../../../core/src/fields/field.js";
import { createSubmissionEngine } from "../../../core/src/submission/engine.js";
import { validateAsync } from "../../../core/src/validation/validate-async.js";
import { createFieldPending } from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createFieldsForm, createHeadlessForm, createSource } from "./headless-form.js";
import { createEffect, Errored } from "./solid.js";

// Features on the headless form, through the adapter in headless-form.ts. It
// finds the `connection` by name and ties it to the owner that made the form.

/** Something outside the form that sends text, and logs who listens. */
function createChannel(log: string[] = [], name = "channel") {
  const listeners = new Set<(text: string) => void>();
  return {
    log,
    listeners,
    send: (text: string) => { for (const listener of listeners) listener(text); },
    subscribe(this: void, listener: (text: string) => void) {
      log.push(`${name} start`);
      listeners.add(listener);
      return () => {
        log.push(`${name} stop`);
        listeners.delete(listener);
      };
    },
  };
}
type Channel = ReturnType<typeof createChannel>;

/** Gives `write` what the channel sends, while the form is connected. */
const remote = feature({
  name: "remote",
  requires: ["connection"],
  setup({ form, onCleanup }: FeatureContext<{ connection: Pick<Connection, "add"> }>, channel: Pick<Channel, "log" | "subscribe">, write: (text: string) => void) {
    channel.log.push("setup");
    onCleanup(() => void channel.log.push("cleanup"));
    onCleanup(form.connection.add(() => channel.subscribe(write)));
    return { write };
  },
});

/** Another feature with a resource, so that a form can have two. */
const extra = feature({
  name: "extra",
  requires: ["connection"],
  setup({ form }: FeatureContext<{ connection: Pick<Connection, "add"> }>, start: () => () => void) {
    form.connection.add(start);
  },
});

const contact = defineForm({
  defaultValues: { name: "Ada", city: "London" },
  onSubmit: (): string => "saved",
});
const engine = createSubmissionEngine;

/** The adapter's form, as a component with `channel` makes it. */
const createContact = (channel: Channel) =>
  createHeadlessForm({
    definition: contact,
    engine,
    features: (plan, form) => pipe(plan, connection(), remote(channel, (text) => { form.field("name").setValue(text); })),
  });
type ContactForm = ReturnType<typeof createContact>;

function Name(props: { readonly form: Pick<ContactForm, "field"> }) {
  const handle = props.form.field("name");
  const state = createSource(handle);
  return <input value={state().value} onInput={(event) => handle.setValue(event.currentTarget.value)} />;
}

function mountContact(channel = createChannel()) {
  const forms: ContactForm[] = [];
  const [shown, setShown] = createSignal(true);
  function Contact() {
    const form = createContact(channel);
    forms.push(form);
    channel.log.push("body");
    return <Name form={form} />;
  }
  const { host, dispose } = mount(() => <Show when={shown()}><Contact /></Show>);
  const current = () => {
    const form = forms[forms.length - 1];
    if (!form) throw new Error("The form was not created.");
    return form;
  };
  return { host, dispose, forms, current, setShown, channel };
}

describe("connection", () => {
  it("connects once after the component's body and shows what the resource writes", async () => {
    const { host, channel, forms, current } = mountContact();
    expect(channel.log).toEqual(["setup", "body", "channel start"]);
    const form = current();
    const [handle, api] = [form.field("name"), form.remote];
    const input = get(host, "input");

    channel.send("Grace");
    await settle();
    expect(input.value).toBe("Grace");
    typeText(input, "Lin");
    await settle();
    form.reset();
    await settle();
    expect(input.value).toBe("Ada");

    // Updates run neither the setup nor the start again, and everything stays the same object.
    expect(channel.log).toEqual(["setup", "body", "channel start"]);
    expect(forms).toHaveLength(1);
    expect(form.field("name")).toBe(handle);
    expect(form.remote).toBe(api);
    expect(get(host, "input")).toBe(input);
  });

  it("stops with its owner, and a new mount makes and connects another form", async () => {
    const { host, channel, forms, setShown } = mountContact();
    channel.send("Grace");
    channel.log.length = 0;
    setShown(false);
    await settle();
    expect(channel.log).toEqual(["channel stop", "cleanup"]);
    channel.send("late");
    expect(forms[0]?.get().values.name).toBe("Grace");

    channel.log.length = 0;
    setShown(true);
    await settle();
    expect(channel.log).toEqual(["setup", "body", "channel start"]);
    expect(forms).toHaveLength(2);
    expect(forms[1]).not.toBe(forms[0]);
    channel.send("Lin");
    await settle();
    expect(get(host, "input").value).toBe("Lin");
    expect(forms[0]?.get().values.name).toBe("Grace");
  });

  it("starts before the effects of the component and its children", async () => {
    const channel = createChannel();
    const logged = (name: string) => { createEffect(() => name, (text) => void channel.log.push(text)); };
    function Child() {
      logged("child effect");
      return null;
    }
    mount(() => {
      createContact(channel);
      logged("own effect");
      return <Child />;
    });
    await settle();
    expect(channel.log.slice(0, 2)).toEqual(["setup", "channel start"]);
    expect(channel.log).toHaveLength(4);
    expect(channel.log).toEqual(expect.arrayContaining(["child effect", "own effect"]));
  });

  it("keeps two forms apart", async () => {
    const first = mountContact();
    const second = mountContact();
    first.channel.send("Grace");
    first.dispose();
    await settle();
    expect(first.channel.listeners.size).toBe(0);
    second.channel.send("Lin");
    await settle();
    expect(get(second.host, "input").value).toBe("Lin");
    expect(first.current().get().values.name).toBe("Grace");
  });

  it("drives any feature with that name", () => {
    const channel = createChannel();
    const starts: (() => () => void)[] = [];
    let stops: (() => void)[] = [];
    // It registers no cleanup, so only the adapter can stop it.
    const substitute = feature({
      name: "connection",
      setup: () => ({
        add(this: void, start: () => () => void) {
          starts.push(start);
          return () => {};
        },
        connect(this: void) {
          channel.log.push("connect");
          stops = starts.map((start) => start());
        },
        disconnect(this: void) {
          channel.log.push("disconnect");
          for (const stop of stops.splice(0)) stop();
        },
      }),
    });
    const { dispose } = mount(() => {
      createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, substitute(), remote(channel, () => {})) });
      return null;
    });
    expect(channel.log).toEqual(["setup", "connect", "channel start"]);
    dispose();
    expect(channel.log.slice(3)).toEqual(["cleanup", "disconnect", "channel stop"]);
  });

  it("isn't needed by features that hold nothing", () => {
    const cleanup = vi.fn<() => void>();
    const plain = feature({
      name: "plain",
      setup({ onCleanup }, size: number) {
        onCleanup(cleanup);
        return { size };
      },
    });
    let size = 0;
    const { dispose } = mount(() => {
      size = createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, plain(3)) }).plain.size;
      return null;
    });
    expect(size).toBe(3);
    expect(cleanup).not.toHaveBeenCalled();
    dispose();
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it("shows an effect that reads two fields each commit of a feature whole", async () => {
    const seen: string[] = [];
    const channel = createChannel();
    mount(() => {
      const form = createHeadlessForm({
        definition: contact,
        engine,
        features: (plan, given) =>
          pipe(plan, connection(), remote(channel, (text) => {
            given.run(() => {
              given.field("name").setValue(text);
              given.field("city").setValue(text);
            });
          })),
      });
      const [name, city] = [createSource(form.field("name")), createSource(form.field("city"))];
      createEffect(() => `${name().value} ${city().value}`, (text) => void seen.push(text));
      return null;
    });
    await settle();
    channel.send("Paris");
    await settle();
    expect(seen).toEqual(["Ada London", "Paris Paris"]);
  });
});

describe("cancellation", () => {
  it("cancels the pending submission while the resources still run, then refuses both", async () => {
    const channel = createChannel();
    const signals: { readonly aborted: boolean }[] = [];
    const saving = defineForm({
      defaultValues: { name: "Ada" },
      onSubmit(_values, { signal }) {
        signals.push(signal);
        return new Promise<string>(() => {});
      },
    });
    const make = () => createHeadlessForm({
      definition: saving,
      engine,
      features: (plan, form) => pipe(plan, connection(), remote({
        ...channel,
        subscribe(write) {
          const stop = channel.subscribe(write);
          const unwatch = form.status.subscribe(() => { channel.log.push(form.status.get().status); });
          return () => {
            unwatch();
            stop();
          };
        },
      }, () => {})),
    });
    let made: ReturnType<typeof make> | undefined;
    const { dispose } = mount(() => {
      made = make();
      return null;
    });
    if (!made) throw new Error("The form was not created.");
    const form = made;
    const submitted = form.submit();
    await vi.waitFor(() => { expect(signals).toHaveLength(1); });
    dispose();
    expect(await submitted).toMatchObject({ status: "cancelled" });
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect(channel.log).toEqual(["setup", "channel start", "submitting", "idle", "channel stop", "cleanup"]);

    form.connection.connect();
    expect(channel.listeners.size).toBe(0);
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
    expect(signals).toHaveLength(1);
  });
});

/** Renders `Child` in an error boundary that shows the message. */
function mountGuarded(Child: () => null) {
  return mount(() => <Errored fallback={(error) => <p>{String(error())}</p>}><Child /></Errored>);
}
const shownError = (host: ParentNode) => getAs(host, "p", HTMLElement).textContent;

/** Calls `fn` and returns the message of what it threw, if anything. */
function thrownBy(fn: () => void): string | undefined {
  try {
    fn();
    return undefined;
  } catch (error) {
    return String(error);
  }
}

describe("failures", () => {
  it("starts nothing when the component throws after making the form", async () => {
    const channel = createChannel();
    const { host, dispose } = mountGuarded(() => {
      createContact(channel);
      throw new Error("broken component");
    });
    await settle();
    expect(shownError(host)).toBe("Error: broken component");
    expect(channel.log).not.toContain("channel start");
    // Solid 2 keeps what failed until the boundary goes. Solid 1 drops it at once.
    dispose();
    expect(channel.log).toEqual(["setup", "cleanup"]);
  });

  it("cleans up when a later setup throws, and shows that error", async () => {
    const channel = createChannel();
    const broken = feature({ name: "broken", setup: () => { throw new Error("broken setup"); } });
    const { host } = mountGuarded(() => {
      createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, connection(), remote(channel, () => {}), broken()) });
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: broken setup");
    expect(channel.log).toEqual(["setup", "cleanup"]);
  });

  it("stops what had started when a resource can't start, and shows that error", async () => {
    const channel = createChannel();
    const { host, dispose } = mountGuarded(() => {
      createHeadlessForm({
        definition: contact,
        engine,
        features: (plan) => pipe(plan, connection(), remote(channel, () => {}), extra(() => { throw new Error("no start"); })),
      });
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: no start");
    // Solid 2 keeps the failed owner until the boundary goes, but the form doesn't wait for that.
    expect(channel.log).toEqual(["setup", "channel start", "channel stop", "cleanup"]);
    dispose();
    expect(channel.log).toHaveLength(4);
  });

  it.each([
    { cleanups: "work", fail: () => {} },
    { cleanups: "throw too", fail: () => { throw new Error("no cleanup"); } },
  ])("disposes the form at once and only once when a substitute's connect throws halfway and its cleanups $cleanups", async ({ fail }) => {
    const channel = createChannel();
    const signals: { readonly aborted: boolean }[] = [];
    const settled: Promise<{ readonly status: string }>[] = [];
    const saving = defineForm({
      defaultValues: { name: "Ada" },
      onSubmit(_values, { signal }) {
        signals.push(signal);
        return new Promise<string>(() => {});
      },
    });
    const substitute = feature({
      name: "connection",
      setup({ onCleanup }, submit: () => Promise<{ readonly status: string }>) {
        let stop: (() => void) | undefined;
        onCleanup(() => {
          channel.log.push("cleanup");
          fail();
        });
        return {
          connect() {
            stop = channel.subscribe(() => {});
            settled.push(submit());
            throw new Error("no connect");
          },
          disconnect() {
            channel.log.push("disconnect");
            stop?.();
            fail();
          },
        };
      },
    });
    const { host, dispose } = mountGuarded(() => {
      createHeadlessForm({ definition: saving, engine, features: (plan, form) => pipe(plan, substitute(form.submit)) });
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: no connect");
    // The boundary still stands, so nothing here waited for it to go.
    const once = ["channel start", "cleanup", "disconnect", "channel stop"];
    expect(channel.log).toEqual(once);
    expect(channel.listeners.size).toBe(0);
    expect(settled).toHaveLength(1);
    expect(await settled[0]).toMatchObject({ status: "cancelled" });
    // The engine may have cancelled before it called `onSubmit`.
    expect(signals.every(({ aborted }) => aborted)).toBe(true);

    dispose();
    expect(channel.log).toEqual(once);
  });

  it("stops the other resources when one can't stop", () => {
    const channel = createChannel();
    const { dispose } = mount(() => {
      createHeadlessForm({
        definition: contact,
        engine,
        features: (plan) => pipe(plan, connection(), remote(channel, () => {}), extra(() => () => { throw new Error("no stop"); })),
      });
      return null;
    });
    expect(thrownBy(dispose)).toBe("Error: no stop");
    expect(channel.log).toEqual(["setup", "channel start", "channel stop", "cleanup"]);
  });

  it("disconnects a substitute even when a cleanup throws, and throws the first error", () => {
    const disconnect = vi.fn<() => void>(() => { throw new Error("no disconnect"); });
    const substitute = feature({
      name: "connection",
      setup({ onCleanup }) {
        onCleanup(() => { throw new Error("no cleanup"); });
        return { connect: () => {}, disconnect };
      },
    });
    const { dispose } = mount(() => {
      createHeadlessForm({ definition: contact, engine, features: (plan) => pipe(plan, substitute()) });
      return null;
    });
    expect(thrownBy(dispose)).toBe("Error: no cleanup");
    expect(disconnect).toHaveBeenCalledOnce();
  });
});

describe("fields form", () => {
  const signals: { readonly aborted: boolean }[] = [];
  const pendingCheck = validateAsync((_value: string, { signal }) => {
    if (signal) signals.push(signal);
    return new Promise<undefined>(() => {});
  });
  const team = pipe(defineForm, withFields, withOutput)({
    fields: {
      title: field("", validate((value: string) => (value ? undefined : { message: "Required" }))),
      slug: field("", pendingCheck),
      members: each({ id: field(0), email: field("") }, { keyOf: ({ id }) => id }),
    },
    defaultValues: { title: "Team", members: [{ id: 1, email: "a" }, { id: 2, email: "b" }] },
  });

  it("gives features the rows and the timed handles, and cancels the checks with the owner", async () => {
    signals.length = 0;
    const [titles, slugs, moves] = [createChannel(), createChannel(), createChannel()];
    const reorder = feature({
      name: "reorder",
      requires: ["connection"],
      setup({ form }: FeatureContext<{ connection: Pick<Connection, "add"> }>, move: () => void) {
        form.connection.add(() => moves.subscribe(move));
      },
    });
    const make = () => createFieldsForm({
      definition: team,
      engine,
      rows: fieldRows(),
      timing: fieldTiming({ on: "input" }),
      features: (plan, form) => pipe(
        plan,
        connection(),
        remote(titles, (text) => { form.field("title").setValue(text); }),
        extra(() => slugs.subscribe((text) => { form.field("slug").setValue(text); })),
        reorder(() => {
          const rows = form.rows("members");
          const last = rows.get().rows[1];
          if (last) rows.move(last, 0);
        }),
      ),
    });
    let made: ReturnType<typeof make> | undefined;
    const { host, dispose } = mount(() => {
      const form = make();
      made = form;
      const title = createSource(form.field("title"));
      const pending = createFieldPending(form.field("slug"));
      const members = createSource(form.field("members"));
      return (
        <>
          <p>{title().errors.map(({ message }) => message).join()}</p>
          <output>{pending() ? "checking" : ""}</output>
          <ul>{members().value.map(({ id }) => id).join()}</ul>
        </>
      );
    });
    if (!made) throw new Error("The form was not created.");
    const form = made;
    const text = (selector: string) => getAs(host, selector, HTMLElement).textContent;

    titles.send("");
    slugs.send("a");
    await settle();
    expect([text("p"), text("output")]).toEqual(["Required", "checking"]);
    titles.send("Crew");
    await settle();
    expect(text("p")).toBe("");

    const [first, second] = form.rows("members").get().rows;
    moves.send("move");
    await settle();
    expect(text("ul")).toBe("2,1");
    expect(form.rows("members").get().rows).toEqual([second, first]);
    expect(form.rows("members").get().rows[0]).toBe(second);

    expect(signals.map(({ aborted }) => aborted)).toEqual([false]);
    dispose();
    expect(signals.map(({ aborted }) => aborted)).toEqual([true]);
    expect([titles, slugs, moves].map(({ listeners }) => listeners.size)).toEqual([0, 0, 0]);
    expect(form.validate(["title"])).toMatchObject({ status: "cancelled" });
  });
});
