import { act, type ReactNode, StrictMode, useEffect, useState } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type Commits, useCommits } from "./__tests__/helpers.js";
import { define, type HeadlessForm, type Readable, Subscribe, useForm, useSelector } from "./index.js";

interface Values {
  name: string;
  age: number;
}
type ContactForm = HeadlessForm<Values, string>;

let finish: ((result: string) => void) | undefined;
const defaultValues: Values = { name: "Ada", age: 36 };
const contact = define({
  defaultValues,
  onSubmit: () => new Promise<string>((resolve) => { finish = resolve; }),
});
const makeForm = (): ContactForm => {
  const { "~mount": mount } = contact;
  if (!mount) throw new Error("Missing form mount");
  // `define` mounts a headless form of its own values.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return mount().form as ContactForm;
};

const commits: Commits = new Map();
const recoverable = vi.fn<(error: unknown) => void>();
let container: HTMLElement;
let unmount: () => void;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  commits.clear();
  recoverable.mockReset();
  vi.spyOn(console, "error");
  container = document.body.appendChild(document.createElement("div"));
  unmount = () => {};
});

afterEach(() => {
  unmount();
  container.remove();
  // React reports a hydration mismatch or an unstable snapshot in one of these.
  const reports = [...recoverable.mock.calls, ...vi.mocked(console.error).mock.calls];
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (reports.length) throw new Error(JSON.stringify(reports));
});

function show(page: ReactNode) {
  const root = createRoot(container);
  unmount = () => act(() => root.unmount());
  const render = (next: ReactNode) => act(() => root.render(<StrictMode>{next}</StrictMode>));
  render(page);
  return render;
}

/** A source that counts its subscriptions. */
function counted<T>(source: Readable<T>) {
  const counts = { subscribed: 0, active: 0 };
  const readable: Readable<T> = {
    get: source.get,
    subscribe(listener) {
      counts.subscribed++;
      counts.active++;
      const stop = source.subscribe(listener);
      return () => {
        counts.active--;
        stop();
      };
    },
  };
  return { readable, counts };
}

it("renders again only when the selected part of a form, field or status changes", async () => {
  const form = makeForm();
  function Adult() {
    useCommits(commits, "form");
    return <p>{String(useSelector(form, ({ values }) => values.age >= 18))}</p>;
  }
  function Name() {
    useCommits(commits, "field");
    return <p>{useSelector(form.field("name"), ({ value }) => value.length)}</p>;
  }
  function Status() {
    useCommits(commits, "status");
    return <p>{useSelector(form.status, ({ status }) => status)}</p>;
  }
  show(<><Adult /><Name /><Status /></>);
  expect(container.textContent).toBe("true3idle");
  commits.clear();
  act(() => form.field("age").setValue(37));
  act(() => form.field("name").setValue("Eve"));
  expect(Object.fromEntries(commits)).toEqual({});
  act(() => form.field("age").setValue(9));
  expect(Object.fromEntries(commits)).toEqual({ form: 1 });
  act(() => form.field("name").setValue("Grace"));
  expect(Object.fromEntries(commits)).toEqual({ form: 1, field: 1 });
  await act(async () => void form.submit());
  expect(container.textContent).toBe("false5submitting");
  await act(async () => finish?.("ok"));
  expect(container.textContent).toBe("false5succeeded");
  expect(Object.fromEntries(commits)).toEqual({ form: 1, field: 1, status: 2 });
});

it("keeps a value that equals the last one across inline selectors, and subscribes once", () => {
  const { readable, counts } = counted(makeForm());
  const seen = new Set<object>();
  let rerender: () => void;
  function Name() {
    const [, setCount] = useState(0);
    const name = useSelector(readable, ({ values }) => ({ name: values.name }), (a, b) => a.name === b.name);
    useEffect(() => {
      seen.add(name);
      rerender = () => setCount((count) => count + 1);
    });
    return <p>{name.name}</p>;
  }
  show(<Name />);
  const { subscribed } = counts;
  act(() => rerender());
  act(() => rerender());
  // StrictMode's extra first render may have made one of its own.
  expect(seen.size).toBe(1);
  expect(counts).toEqual({ subscribed, active: 1 });
});

it("renders an inline selector that makes a new object without looping", () => {
  const form = makeForm();
  function Name() {
    useCommits(commits, "name");
    return <p>{useSelector(form, ({ values }) => ({ name: values.name })).name}</p>;
  }
  show(<Name />);
  commits.clear();
  act(() => form.field("name").setValue("Grace"));
  expect(container.textContent).toBe("Grace");
  expect(commits.get("name")).toBe(1);
});

const Part = ({ of, part }: { readonly of: Readable<ReturnType<ContactForm["get"]>>; readonly part: keyof Values }) => (
  <p>{useSelector(of, ({ values }) => values[part])}</p>
);

it("follows new props and another source, and unsubscribes", () => {
  const one = counted(makeForm());
  const other = makeForm();
  other.field("name").setValue("Grace");
  const two = counted(other);
  const render = show(<Part of={one.readable} part="name" />);
  render(<Part of={one.readable} part="age" />);
  expect(container.textContent).toBe("36");
  render(<Part of={two.readable} part="name" />);
  expect(container.textContent).toBe("Grace");
  expect([one.counts.active, two.counts.active]).toEqual([0, 1]);
  render(null);
  expect(two.counts.active).toBe(0);
});

it("renders only the children of Subscribe", async () => {
  const form = makeForm();
  function Page() {
    useCommits(commits, "page");
    return (
      <>
        <Subscribe source={form.status} select={({ status }) => status === "submitting"}>
          {(saving) => <button disabled={saving}>Save</button>}
        </Subscribe>
        <Subscribe source={form} select={({ values }) => [values.name]} equals={(a, b) => a[0] === b[0]}>
          {([name]) => { inner(); return name; }}
        </Subscribe>
        <Subscribe source={form} select={() => 1}>{() => undefined}</Subscribe>
      </>
    );
  }
  const inner = vi.fn<() => void>();
  show(<Page />);
  expect(container.innerHTML).toBe("<button>Save</button>Ada");
  commits.clear();
  inner.mockClear();
  act(() => form.field("age").setValue(37));
  expect(inner).not.toHaveBeenCalled();
  act(() => form.field("name").setValue("Grace"));
  await act(async () => void form.submit());
  expect(container.innerHTML).toBe('<button disabled="">Save</button>Grace');
  expect(commits.size).toBe(0);
});

it("renders on the server, hydrates a field with its first state, then shows an earlier edit", async () => {
  let form: ContactForm | undefined;
  function Contact({ edited }: { readonly edited: boolean }) {
    const made = useForm(contact);
    useState(() => {
      if (edited) {
        made.field("name").setValue("Grace");
        made.field("age").setValue(37);
      }
      return false;
    });
    useEffect(() => {
      form = made;
    }, [made]);
    return (
      <>
        <Subscribe source={made.field("name")} select={({ value }) => ({ value })}>{({ value }) => <p>{value}</p>}</Subscribe>
        <Subscribe source={made} select={({ values }) => [values.age]}>{([age]) => <p>{age}</p>}</Subscribe>
        <Subscribe source={made.status} select={({ status }) => status}>{(status) => <p>{status}</p>}</Subscribe>
      </>
    );
  }
  const html = renderToString(<Contact edited />);
  expect(html).toBe("<p>Ada</p><p>36</p><p>idle</p>");
  container.innerHTML = html;
  const served = [...container.children];
  await act(async () => {
    const root = hydrateRoot(container, <Contact edited />, { onRecoverableError: recoverable });
    unmount = () => act(() => root.unmount());
  });
  expect([...container.children]).toEqual(served);
  expect(container.textContent).toBe("Grace37idle");
  act(() => form?.field("name").setValue("Lin"));
  expect(container.textContent).toBe("Lin37idle");
});
