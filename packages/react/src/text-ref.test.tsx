import { act, fireEvent, render, screen } from "@testing-library/react";
import { type ReactNode, StrictMode, Suspense, use, useEffect } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { define, type HeadlessForm, type StateHandle, useFieldState, useForm, useTextRef } from "./index.js";

// `useTextRef` on the server's HTML of a form, all through the
// package's entry. Every page hydrates under StrictMode.

interface Values {
  readonly name: string;
  readonly email: string;
  readonly nickname?: string;
}
type ContactForm = HeadlessForm<Values, undefined>;

const start: Values = { name: "Ada", email: " ada@lab " };
const contact = define({ defaultValues: start });

/** The form that mounted last. */
let form: ContactForm | undefined;
/** Set by a test to hold back the hydration of the inputs. */
let held: Promise<void> | undefined;
let cleanUp: (() => void)[] = [];
const onRecoverableError = vi.fn<(error: unknown) => void>();

beforeEach(() => {
  form = undefined;
  held = undefined;
  onRecoverableError.mockClear();
});

afterEach(() => {
  for (const undo of cleanUp) undo();
  cleanUp = [];
  // React reports a hydration mismatch here.
  if (onRecoverableError.mock.calls.length > 0) throw onRecoverableError.mock.calls[0]?.[0];
});

interface TextProps {
  readonly label: string;
  readonly type?: string;
  readonly handle: StateHandle<string> | StateHandle<string | undefined>;
}

function Text({ label, type, handle }: TextProps) {
  const { value } = useFieldState<string | undefined, unknown>(handle);
  return (
    <input
      ref={useTextRef(handle)}
      type={type ?? "text"}
      aria-label={label}
      value={value ?? ""}
      onChange={(event) => handle.setValue(event.target.value)}
    />
  );
}

function Fields({ of }: { readonly of: ContactForm }) {
  if (held) use(held);
  return (
    <>
      <Text label="name" handle={of.field("name")} />
      <Text label="email" type="email" handle={of.field("email")} />
      <Text label="nickname" handle={of.field("nickname")} />
    </>
  );
}

function Page() {
  const made = useForm(contact);
  useEffect(() => {
    form = made;
  }, [made]);
  return (
    <Suspense fallback={null}>
      <Fields of={made} />
    </Suspense>
  );
}

const input = (label = "name") => screen.getByLabelText<HTMLInputElement>(label);

/** Types before the input hydrates, so React hears of the focus at most. */
async function typeEarly(text: string, label = "name") {
  const element = input(label);
  await act(async () => element.focus());
  element.value = text;
  // Email inputs have no selection.
  if (element.selectionStart !== null) element.setSelectionRange(1, 2, "backward");
}

const selection = ({ selectionStart, selectionEnd, selectionDirection }: HTMLInputElement) => [selectionStart, selectionEnd, selectionDirection];

function serve(page: ReactNode) {
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<StrictMode>{page}</StrictMode>);
  cleanUp.push(() => container.remove());
  return async () => {
    const root = await act(async () => hydrateRoot(container, <StrictMode>{page}</StrictMode>, { onRecoverableError }));
    const unmount = () => act(() => root.unmount());
    cleanUp.unshift(unmount);
    return unmount;
  };
}

/** Holds back the inputs' hydration until the returned function is called. */
function hold() {
  let release: (() => void) | undefined;
  held = new Promise((resolve) => {
    release = resolve;
  });
  return () => act(async () => release?.());
}

function mounted() {
  if (!form) throw new Error("No form is mounted.");
  return form;
}

it("saves text typed before hydration and leaves the element alone", async () => {
  const hydrate = serve(<Page />);
  const served = input();
  await typeEarly("Ada!");
  await hydrate();
  expect(mounted().get().values).toEqual({ ...start, name: "Ada!" });
  expect(mounted().field("name").get()).toMatchObject({ value: "Ada!", dirty: true });
  expect([input(), document.activeElement]).toEqual([served, served]);
  expect([served.value, ...selection(served)]).toEqual(["Ada!", 1, 2, "backward"]);
  act(() => mounted().field("email").setValue("ada@home"));
  expect([served.value, ...selection(served)]).toEqual(["Ada!", 1, 2, "backward"]);
  fireEvent.change(served, { target: { value: "Ada!?" } });
  expect(mounted().get().values).toMatchObject({ name: "Ada!?", email: "ada@home" });
  act(() => mounted().reset());
  expect(served.value).toBe("Ada");
});

it("saves an emptied input, and one whose field had no value", async () => {
  const hydrate = serve(<Page />);
  await typeEarly("");
  await typeEarly("Countess", "nickname");
  await hydrate();
  expect(mounted().get().values).toEqual({ ...start, name: "", nickname: "Countess" });
});

it("writes nothing for inputs nobody typed in, even one that trims its value", async () => {
  const hydrate = serve(<Page />);
  expect(input("email").value).toBe("ada@lab");
  await hydrate();
  expect(mounted().get().values).toBe(start);
});

it("saves text typed while the input waited to hydrate", async () => {
  const hydrate = serve(<Page />);
  const release = hold();
  await hydrate();
  await typeEarly("Ada!");
  act(() => mounted().field("email").setValue("ada@home"));
  expect(mounted().field("name").get().value).toBe("Ada");
  await release();
  expect(mounted().get().values).toEqual({ name: "Ada!", email: "ada@home" });
  expect([input().value, ...selection(input())]).toEqual(["Ada!", 1, 2, "backward"]);
});

it("drops the typed text when the field changed before the input hydrated", async () => {
  const hydrate = serve(<Page />);
  const release = hold();
  await hydrate();
  await typeEarly("Ada!");
  await typeEarly("Countess", "nickname");
  act(() => mounted().field("name").setValue("Grace"));
  await release();
  expect(input().value).toBe("Grace");
  expect(mounted().get().values).toEqual({ ...start, name: "Grace", nickname: "Countess" });
});

it("writes nothing when the page goes away before the input hydrates", async () => {
  const hydrate = serve(<Page />);
  const release = hold();
  const unmount = await hydrate();
  await typeEarly("Ada!");
  unmount();
  await release();
  expect(mounted().get().values).toBe(start);
});

function Loud({ handle }: { readonly handle: StateHandle<string> }) {
  const { value } = useFieldState(handle);
  return <input ref={useTextRef(handle)} aria-label="loud" value={value.toUpperCase()} readOnly />;
}

it("writes nothing outside hydration, whatever the input shows", () => {
  let made: ContactForm | undefined;
  function Client({ shown }: { readonly shown: boolean }) {
    const own = useForm(contact);
    useEffect(() => {
      made = own;
    }, [own]);
    return shown && <Loud handle={own.field("name")} />;
  }
  const { rerender } = render(<Client shown />);
  expect([input("loud").value, made?.get().values]).toEqual(["ADA", start]);
  act(() => made?.field("name").setValue("Grace"));
  rerender(<Client shown={false} />);
  rerender(<Client shown />);
  expect([input("loud").value, made?.get().values.name]).toEqual(["GRACE", "Grace"]);
});

function Area({ label, handle }: Pick<TextProps, "label" | "handle">) {
  const { value } = useFieldState<string | undefined, unknown>(handle);
  return <textarea ref={useTextRef(handle)} aria-label={label} value={value ?? ""} onChange={(event) => handle.setValue(event.target.value)} />;
}
function Areas({ of }: { readonly of: ContactForm }) {
  if (held) use(held);
  return <><Area label="name" handle={of.field("name")} /><Area label="nickname" handle={of.field("nickname")} /></>;
}
function AreaPage() {
  const made = useForm(contact);
  useEffect(() => {
    form = made;
  }, [made]);
  return <Suspense fallback={null}><Areas of={made} /></Suspense>;
}
const area = (label = "name") => screen.getByLabelText<HTMLTextAreaElement>(label);
async function typeIn(label: string, text: string) {
  await act(async () => area(label).focus());
  area(label).value = text;
  area(label).setSelectionRange(1, 2, "backward");
}

describe("a textarea", () => {
  it("keeps its text, focus and selection from before hydration", async () => {
    const hydrate = serve(<AreaPage />);
    const served = area();
    await typeIn("nickname", "Countess");
    await typeIn("name", "Ada\nLovelace");
    await hydrate();
    expect(mounted().get().values).toEqual({ ...start, name: "Ada\nLovelace", nickname: "Countess" });
    expect([area(), document.activeElement]).toEqual([served, served]);
    expect([served.value, served.selectionStart, served.selectionEnd, served.selectionDirection]).toEqual(["Ada\nLovelace", 1, 2, "backward"]);
    fireEvent.change(served, { target: { value: "Ada" } });
    expect(mounted().field("name").get()).toMatchObject({ value: "Ada", dirty: false });
  });

  it("keeps an emptied one, and writes nothing for one nobody typed in", async () => {
    const hydrate = serve(<AreaPage />);
    await typeIn("name", "");
    await hydrate();
    expect(mounted().get().values).toEqual({ ...start, name: "" });
  });

  it("keeps what was typed last while it waited to hydrate", async () => {
    const hydrate = serve(<AreaPage />);
    const release = hold();
    await hydrate();
    await typeIn("name", "Ada?");
    await typeIn("nickname", "Countess");
    // Another field mounts and sees both texts, and then the first one is undone.
    render(<Area label="other" handle={mounted().field("email")} />);
    await typeIn("name", "Ada");
    await release();
    expect(mounted().get().values).toEqual({ ...start, nickname: "Countess" });
  });

  it("drops the typed text when the field changed before it hydrated", async () => {
    const hydrate = serve(<AreaPage />);
    const release = hold();
    await hydrate();
    await typeIn("name", "Ada!");
    act(() => mounted().field("name").setValue("Grace"));
    await release();
    expect([area().value, mounted().get().values]).toEqual(["Grace", { ...start, name: "Grace" }]);
  });
});

/** How often the page looked for its textareas while `work` ran. */
async function scans(work: () => unknown) {
  const query = vi.spyOn(document, "querySelectorAll");
  try {
    await work();
    return query.mock.calls.filter(([selector]) => selector === "textarea").length;
  } finally {
    query.mockRestore();
  }
}

describe("the search for textareas", () => {
  it("doesn't run for fields that mount on the client", async () => {
    expect(await scans(() => render(<AreaPage />))).toBe(0);
    expect(await scans(() => render(<Page />))).toBe(0);
  });

  it("runs while the server's page hydrates, and not for a field that mounts after", async () => {
    const hydrate = serve(<AreaPage />);
    expect(await scans(hydrate)).toBeGreaterThan(0);
    expect(await scans(() => render(<Area label="other" handle={mounted().field("email")} />))).toBe(0);
  });
});
