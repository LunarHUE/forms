import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { typeText } from "./dom.js";
import { type Person, roster, RosterApp, type RosterForm, rosterHtml } from "./headless-features-app.js";
import { flush, hydrate } from "./solid.js";

// Editing keyed rows in a page the server rendered. The rows are found by
// their labels, as a user finds them.

const onSubmit = vi.fn<(values: { people: Person[] }) => Promise<string>>();
let host: HTMLElement;
let stop: (() => void) | undefined;

beforeEach(() => {
  onSubmit.mockReset().mockResolvedValue("saved");
  // What `generateHydrationScript()` puts in a server page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
  host = document.createElement("div");
  host.innerHTML = rosterHtml;
  document.body.append(host);
  // Solid reports a hydration key miss or an unclaimed server node on the console.
  vi.spyOn(console, "warn");
  vi.spyOn(console, "error");
});

afterEach(() => {
  stop?.();
  stop = undefined;
  // Solid 1.9 looks up hydration keys in the whole document, so no markup stays behind.
  host.remove();
  const reports = [...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.error).mock.calls];
  vi.restoreAllMocks();
  if (reports.length > 0) throw new Error(`Console reports during the test:\n${reports.map((args) => args.map(String).join(" ")).join("\n")}`);
});

/** Applies queued writes, then lets the adapter focus a moved element again. */
async function settle() {
  await Promise.resolve();
  flush();
  await Promise.resolve();
}

interface Changes {
  /** Runs while the page hydrates, before its rows render. */
  readonly during?: (form: RosterForm) => void;
  /** Runs right after, in the same task. */
  readonly after?: (form: RosterForm) => void;
}

async function hydrateRoster({ during, after }: Changes = {}) {
  const log: string[] = [];
  let live = 0;
  let made: RosterForm | undefined;
  const dispose = hydrate(
    () => <RosterApp log={log} onForm={(form) => { made = form; during?.(form); }} onLive={(change) => { live += change; }} onSubmit={onSubmit} />,
    host,
  );
  stop = dispose;
  if (!made) throw new Error("The form was not created.");
  const form = made;
  after?.(form);
  flush();
  await settle();
  await settle();
  const rows = form.rows("people");
  return {
    form,
    rows,
    log,
    live: () => live,
    people: () => rows.get().items,
    /** The row of the person with this id. */
    row(this: void, id: number) {
      const { items, rows: list } = rows.get();
      const row = list[items.findIndex((person) => person.id === id)];
      if (!row) throw new Error(`No person ${id}.`);
      return row;
    },
    dispose(this: void) {
      stop = undefined;
      dispose();
    },
  };
}

const inputs = () => [...host.querySelectorAll("input")];
const labelOf = (element: HTMLInputElement) => [...(element.labels ?? [])].map(({ textContent }) => textContent).join(", ");

/** The input with this label. */
function input(label: string): HTMLInputElement {
  const found = inputs().filter((element) => labelOf(element) === label);
  if (found.length !== 1 || !found[0]) throw new Error(`${found.length} inputs are labelled ${label}.`);
  return found[0];
}

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((element) => element.getAttribute("aria-label") === label);
  if (!found) throw new Error(`No button is labelled ${label}.`);
  return found;
}

/** Every input as its label and value, in document order. */
const shown = () => inputs().map((element) => `${labelOf(element)}: ${element.value}`);
/** What `shown` gives for these people. */
const shownFor = (people: readonly Person[]) =>
  people.flatMap(({ name, email }, index) => [`Name ${index + 1}: ${name}`, `Email ${index + 1}: ${email}`]);
const caret = (element: HTMLInputElement) => [element.selectionStart, element.selectionEnd, element.selectionDirection];
/** The text of the element that describes `element`. */
const description = (element: HTMLInputElement) =>
  document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;

/** Types over the selection of the focused input, as a key press does. */
function typeOver(text: string) {
  const { activeElement } = document;
  if (!(activeElement instanceof HTMLInputElement)) throw new Error("No input has the focus.");
  activeElement.setRangeText(text, activeElement.selectionStart ?? 0, activeElement.selectionEnd ?? 0, "end");
  activeElement.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Types into the server's input and leaves "da" selected. */
function typeEarly(): HTMLInputElement {
  const element = input("Name 1");
  element.focus();
  typeText(element, "Ada!");
  element.setSelectionRange(1, 3, "backward");
  return element;
}

/** Moves the first person to the second place. */
const moveFirst = ({ rows }: RosterForm) => {
  const people = rows("people");
  const [row] = people.get().rows;
  if (row) people.move(row, 1);
};

it("adopts the server's rows, labels and focused input, and then edits that row", async () => {
  const served = [...host.querySelectorAll("*")];
  const grace = input("Name 2");
  grace.focus();
  grace.setSelectionRange(1, 3, "backward");

  const { live, log, people } = await hydrateRoster();
  const adopted = [...host.querySelectorAll("*")];
  expect(adopted.map((element) => served.indexOf(element))).toEqual(served.map((_, index) => index));
  expect(shown()).toEqual(shownFor(roster));
  expect(log).toEqual(["setup", "start"]);
  expect(live()).toBe(3);
  expect(document.activeElement).toBe(grace);
  expect(caret(grace)).toEqual([1, 3, "backward"]);

  typeOver("l");
  await settle();
  expect(people().map(({ name }) => name)).toEqual(["Ada", "Glce", "Alan"]);
  expect(shown()).toEqual(shownFor(people()));
  expect(caret(grace).slice(0, 2)).toEqual([2, 2]);
});

describe("text typed before hydration", () => {
  const typed = { id: 1, name: "Ada!", email: "ada@example.com" };
  const [ada, grace, alan] = roster;

  it("is in the input and the form after it, follows the row and is submitted", async () => {
    const element = typeEarly();
    const { form, people, live } = await hydrateRoster();
    expect(element.value).toBe("Ada!");
    expect(people()).toEqual([typed, grace, alan]);
    expect(shown()).toEqual(shownFor([typed, ...roster.slice(1)]));
    expect(document.activeElement).toBe(element);
    expect(caret(element)).toEqual([1, 3, "backward"]);
    expect(form.field("people").get().dirty).toBe(true);

    moveFirst(form);
    await settle();
    expect(input("Name 2")).toBe(element);
    expect(element.value).toBe("Ada!");
    expect(people()).toEqual([grace, typed, alan]);
    expect(shown()).toEqual(shownFor(people()));
    expect(document.activeElement).toBe(element);
    expect(caret(element)).toEqual([1, 3, "backward"]);
    expect(live()).toBe(3);

    expect((await form.submit()).status).toBe("succeeded");
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ people: [grace, typed, alan] });
  });

  it("follows a row that moves in the same task as the hydration", async () => {
    const element = typeEarly();
    const { people } = await hydrateRoster({ after: moveFirst });
    expect(people()).toEqual([grace, typed, alan]);
    expect(input("Name 2")).toBe(element);
    expect(shown()).toEqual(shownFor(people()));
    expect(document.activeElement).toBe(element);
    expect(caret(element)).toEqual([1, 3, "backward"]);
  });

  it("is kept for every input of a row, also an emptied one", async () => {
    typeEarly();
    const email = input("Email 1");
    typeText(email, "");
    const { form, people } = await hydrateRoster();
    expect(people()).toEqual([{ id: 1, name: "Ada!", email: "" }, grace, alan]);
    expect(shown()).toEqual(shownFor(people()));
    expect((await form.submit()).status).toBe("invalid");
    await settle();
    expect(description(email)).toBe("Enter an email");
  });

  it.each(["during", "after"] as const)("gives way to a change the program made %s hydration, which untouched inputs show too", async (when) => {
    const element = typeEarly();
    const early = input("Name 3");
    typeText(early, "Alan!");
    const changed = [{ ...typed, name: "Lovelace" }, { id: 2, name: "Hopper", email: "grace@example.com" }];
    const { people } = await hydrateRoster({
      [when]: (form: RosterForm) => {
        const rows = form.rows("people");
        rows.get().rows.forEach((row, index) => {
          const person = changed[index];
          if (person) rows.set(row, person);
        });
      },
    });
    // The third row has no change of its own, so its typed text stays.
    expect(people()).toEqual([...changed, { id: 3, name: "Alan!", email: "alan@example.com" }]);
    expect(shown()).toEqual(shownFor(people()));
    expect(document.activeElement).toBe(element);
  });

  it("changes nothing in a page nobody typed in, or one that goes away at once", async () => {
    const quiet = await hydrateRoster();
    expect(quiet.people()).toEqual([ada, grace, alan]);
    expect(quiet.form.field("people").get().dirty).toBe(false);
    quiet.dispose();

    host.innerHTML = rosterHtml;
    Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
    typeEarly();
    let gone: RosterForm | undefined;
    await hydrateRoster({
      after: (form) => {
        gone = form;
        stop?.();
        stop = undefined;
      },
    });
    expect(gone?.get().values.people).toEqual(roster);
  });
});

describe("a reorder", () => {
  it.each([
    [1, 1, [2, 1, 3]],
    [1, 2, [2, 3, 1]],
    [2, 0, [2, 1, 3]],
    [2, 2, [1, 3, 2]],
    [3, 0, [3, 1, 2]],
    [3, 1, [1, 3, 2]],
  ])("of person %i to index %i keeps every input, and the focus and selection of each", async (id, to, order) => {
    const { rows, row, people, live } = await hydrateRoster();
    const before = inputs();
    for (const focused of before) {
      focused.focus();
      focused.setSelectionRange(1, 2, "backward");
      rows.move(row(id), to);
      // oxlint-disable-next-line no-await-in-loop
      await settle();
      expect(people().map((person) => person.id)).toEqual(order);
      expect(inputs().map((element) => before.indexOf(element))).toEqual(order.flatMap((moved) => [2 * moved - 2, 2 * moved - 1]));
      expect(shown()).toEqual(shownFor(people()));
      expect(document.activeElement).toBe(focused);
      expect(caret(focused)).toEqual([1, 2, "backward"]);
      rows.replace(roster);
      // oxlint-disable-next-line no-await-in-loop
      await settle();
      expect(inputs().map((element) => before.indexOf(element))).toEqual([0, 1, 2, 3, 4, 5]);
      expect(document.activeElement).toBe(focused);
    }
    expect(live()).toBe(3);
  });

  it("sends the next edits to the moved person, also two in a row before the focus is back", async () => {
    const { rows, row, people } = await hydrateRoster();
    const name = input("Name 3");
    const email = input("Email 3");
    name.focus();
    rows.move(row(3), 0);
    // Solid 2 hasn't moved the inputs yet. Solid 1 has, and the focus isn't back.
    typeText(name, "Alan!");
    typeText(email, "turing@example.com");
    await settle();
    const alan = { id: 3, name: "Alan!", email: "turing@example.com" };
    expect(people()).toEqual([alan, roster[0], roster[1]]);
    expect([input("Name 1"), input("Email 1")]).toEqual([name, email]);

    // After it is, and with another row in the place this one left.
    expect(document.activeElement).toBe(name);
    typeOver("?");
    typeText(input("Name 3"), "Hopper");
    await settle();
    expect(people()).toEqual([{ ...alan, name: "Alan!?" }, roster[0], { id: 2, name: "Hopper", email: "grace@example.com" }]);
    expect(shown()).toEqual(shownFor(people()));
    expect(caret(name).slice(0, 2)).toEqual([6, 6]);
  });

  it("keeps the focus on the button that moved the row, whose label names the new place", async () => {
    const { people } = await hydrateRoster();
    const down = button("Move person 1 down");
    down.focus();
    down.click();
    await settle();
    expect(document.activeElement).toBe(down);
    expect(down.getAttribute("aria-label")).toBe("Move person 2 down");
    down.click();
    await settle();
    expect(document.activeElement).toBe(down);
    expect(button("Move person 3 down")).toBe(down);
    expect(people().map(({ id }) => id)).toEqual([2, 3, 1]);

    button("Move person 3 up").click();
    await settle();
    expect(people().map(({ id }) => id)).toEqual([2, 1, 3]);
    expect(shown()).toEqual(shownFor(people()));
  });
});

it("moves an error with the input it describes, and submits the correction in the new order", async () => {
  const { form, rows, row } = await hydrateRoster();
  const email = input("Email 2");
  typeText(email, "");
  expect((await form.submit()).status).toBe("invalid");
  await settle();
  expect([email.getAttribute("aria-invalid"), description(email)]).toEqual(["true", "Enter an email"]);

  email.focus();
  rows.move(row(2), 0);
  await settle();
  expect(input("Email 1")).toBe(email);
  expect(document.activeElement).toBe(email);
  expect(description(email)).toBe("Enter an email");
  expect([...host.querySelectorAll("[aria-invalid]")]).toHaveLength(1);

  typeOver("hopper@example.com");
  expect((await form.submit()).status).toBe("succeeded");
  await settle();
  expect([email.getAttribute("aria-invalid"), email.getAttribute("aria-describedby")]).toEqual([null, null]);
  expect(onSubmit.mock.calls).toEqual([[{ people: [{ id: 2, name: "Grace", email: "hopper@example.com" }, roster[0], roster[2]] }, expect.anything()]]);
});

describe("cleanup", () => {
  it("drops a removed row's elements and subscription, and ignores late writes to it", async () => {
    const { rows, row, people, live } = await hydrateRoster();
    const grace = input("Name 2");
    const alan = input("Name 3");
    const gone = row(2);
    grace.focus();
    button("Remove person 2").click();
    await settle();
    expect(grace.isConnected).toBe(false);
    expect(document.activeElement).toBe(document.body);
    expect(host.querySelector(`[for="${grace.id}"]`)).toBeNull();
    expect(live()).toBe(2);
    expect(input("Name 2")).toBe(alan);

    rows.set(gone, { id: 2, name: "late", email: "" });
    rows.move(gone, 0);
    await settle();
    expect(people()).toEqual([roster[0], roster[2]]);

    // Removing another row leaves the focus alone.
    alan.focus();
    button("Remove person 1").click();
    await settle();
    expect(document.activeElement).toBe(alan);
    expect(shown()).toEqual(shownFor([{ id: 3, name: "Alan", email: "alan@example.com" }]));
    expect(live()).toBe(1);
  });

  it("stops the rows, the resource and the pending submission when the page goes away after a move", async () => {
    const { form, rows, row, live, log, dispose } = await hydrateRoster();
    input("Name 3").focus();
    rows.move(row(3), 0);
    onSubmit.mockReturnValue(new Promise(() => {}));
    const pending = form.submit();
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    // Not settled, so the focus is still to be given back when the elements go.
    dispose();
    host.remove();
    await settle();
    expect(document.activeElement).toBe(document.body);
    expect(live()).toBe(0);
    expect(log).toEqual(["setup", "start", "stop", "cleanup"]);
    expect(rows.get().rows).toEqual([]);
    expect(await pending).toMatchObject({ status: "cancelled" });
    expect(await form.submit()).toMatchObject({ status: "cancelled" });
  });
});
