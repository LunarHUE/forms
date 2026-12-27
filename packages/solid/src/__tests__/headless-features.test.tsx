import { createSignal, Show } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  createFieldPending,
  createFieldState,
  createForm,
  define,
  each,
  field,
  fieldTiming,
  pipe,
  validate,
  validateAsync,
  withFeature,
  withFields,
  withRows,
  withTimedValidation,
} from "../index.js";
import { get, getAs, mount, settle, typeText } from "./dom.js";
import { createEffect, Errored } from "./solid.js";

// Custom features on `createForm`, whose resources run with the owner that made the form.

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

type Start = () => () => void;
/** What a setup gets as `onConnect`. */
type OnConnect = (start: Start) => unknown;

/** The setup of a feature that gives `write` what the channel sends, while the form is connected. */
function remote(channel: Pick<Channel, "log" | "subscribe">, write: (text: string) => void, onConnect: OnConnect) {
  channel.log.push("setup");
  onConnect(() => channel.subscribe(write));
  return { write };
}

const contact = define({
  defaultValues: { name: "Ada", city: "London" },
  onSubmit: (): string => "saved",
});

/** `contact` with a feature that writes what `channel` sends to the name. */
const listening = (channel: Channel) =>
  withFeature(contact, "remote", (form, onConnect) => remote(channel, (text) => { form.field("name").setValue(text); }, onConnect));
/** `listening` with a second resource. */
const listeningWith = (channel: Channel, start: Start) =>
  withFeature(listening(channel), "extra", (_form, onConnect) => { onConnect(start); });
const createContact = (channel: Channel) => createForm(listening(channel));
type ContactForm = ReturnType<typeof createContact>;

function Name(props: { readonly form: Pick<ContactForm, "field"> }) {
  const handle = props.form.field("name");
  const state = createFieldState(handle);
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
    expect(channel.log).toEqual(["channel stop"]);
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

  it("isn't needed by a feature that holds nothing", () => {
    let size = 0;
    mount(() => {
      ({ size } = createForm(withFeature(contact, "plain", () => ({ size: 3 }))).plain);
      return null;
    });
    expect(size).toBe(3);
  });

  it("shows an effect that reads two fields each commit of a feature whole", async () => {
    const seen: string[] = [];
    const channel = createChannel();
    mount(() => {
      const form = createForm(
        withFeature(contact, "remote", (given, onConnect) =>
          remote(channel, (text) => {
            given.run(() => {
              given.field("name").setValue(text);
              given.field("city").setValue(text);
            });
          }, onConnect)),
      );
      const [name, city] = [createFieldState(form.field("name")), createFieldState(form.field("city"))];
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
    const saving = define({
      defaultValues: { name: "Ada" },
      onSubmit(_values, { signal }) {
        signals.push(signal);
        return new Promise<string>(() => {});
      },
    });
    const watched = withFeature(saving, "watch", (form, onConnect) => {
      channel.log.push("setup");
      const start = () => {
        const stop = channel.subscribe(() => {});
        const unwatch = form.status.subscribe(() => { channel.log.push(form.status.get().status); });
        return () => {
          unwatch();
          stop();
        };
      };
      onConnect(start);
      return { again: () => onConnect(start) };
    });
    const make = () => createForm(watched);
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
    expect(channel.log).toEqual(["setup", "channel start", "submitting", "idle", "channel stop"]);

    expect(() => { form.watch.again(); }).toThrow("after its form is disposed");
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
    expect(channel.log).toEqual(["setup"]);
  });

  it("starts nothing when a later setup throws, and shows that error", async () => {
    const channel = createChannel();
    const broken = withFeature(listening(channel), "broken", () => { throw new Error("broken setup"); });
    const { host } = mountGuarded(() => {
      createForm(broken);
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: broken setup");
    expect(channel.log).toEqual(["setup"]);
  });

  it("stops what had started when a resource can't start, and shows that error", async () => {
    const channel = createChannel();
    const { host, dispose } = mountGuarded(() => {
      createForm(listeningWith(channel, () => { throw new Error("no start"); }));
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: no start");
    // Solid 2 keeps the failed owner until the boundary goes, but the form doesn't wait for that.
    expect(channel.log).toEqual(["setup", "channel start", "channel stop"]);
    dispose();
    expect(channel.log).toHaveLength(3);
  });

  it.each([
    { stops: "work", fail: () => {} },
    { stops: "throw too", fail: () => { throw new Error("no stop"); } },
  ])("disposes the form at once and only once when a resource submits and then can't start, and the stops $stops", async ({ fail }) => {
    const channel = createChannel();
    const signals: { readonly aborted: boolean }[] = [];
    const settled: Promise<{ readonly status: string }>[] = [];
    const saving = define({
      defaultValues: { name: "Ada" },
      onSubmit(_values, { signal }) {
        signals.push(signal);
        return new Promise<string>(() => {});
      },
    });
    const half = withFeature(saving, "half", (form, onConnect) => {
      onConnect(() => {
        const stop = channel.subscribe(() => {});
        return () => {
          stop();
          fail();
        };
      });
      onConnect(() => {
        settled.push(form.submit());
        throw new Error("no connect");
      });
    });
    const { host, dispose } = mountGuarded(() => {
      createForm(half);
      return null;
    });
    await settle();
    expect(shownError(host)).toBe("Error: no connect");
    // The boundary still stands, so nothing here waited for it to go.
    expect(channel.log).toEqual(["channel start", "channel stop"]);
    expect(settled).toHaveLength(1);
    expect(await settled[0]).toMatchObject({ status: "cancelled" });
    // The engine may have cancelled before it called `onSubmit`.
    expect(signals.every(({ aborted }) => aborted)).toBe(true);

    dispose();
    expect(channel.log).toHaveLength(2);
  });

  it("stops the other resources when one can't stop", () => {
    const channel = createChannel();
    const { dispose } = mount(() => {
      createForm(listeningWith(channel, () => () => { throw new Error("no stop"); }));
      return null;
    });
    expect(thrownBy(dispose)).toBe("Error: no stop");
    expect(channel.log).toEqual(["setup", "channel start", "channel stop"]);
  });

});

describe("a form with rows and timed checks", () => {
  const signals: { readonly aborted: boolean }[] = [];
  const pendingCheck = validateAsync((_value: string, { signal }) => {
    if (signal) signals.push(signal);
    return new Promise<undefined>(() => {});
  });
  const team = pipe(define, withFields, withRows, withTimedValidation(fieldTiming({ on: "input" })))({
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
    const listeningTeam = withFeature(team, "remote", (form, onConnect) => {
      onConnect(() => titles.subscribe((text) => { form.field("title").setValue(text); }));
      onConnect(() => slugs.subscribe((text) => { form.field("slug").setValue(text); }));
      onConnect(() => moves.subscribe(() => {
        const rows = form.rows("members");
        const last = rows.get().rows[1];
        if (last) rows.move(last, 0);
      }));
    });
    const make = () => createForm(listeningTeam);
    let made: ReturnType<typeof make> | undefined;
    const { host, dispose } = mount(() => {
      const form = make();
      made = form;
      const title = createFieldState(form.field("title"));
      const pending = createFieldPending(form.field("slug"));
      const members = createFieldState(form.field("members"));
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
