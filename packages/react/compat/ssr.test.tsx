import { fireEvent } from "@testing-library/dom";
import { useEffect } from "react";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { StateHandle } from "../src/index.js";
import { act, hydrate } from "./render.js";

type Adapter = typeof import("../src/index.js");

// Each test loads the adapter twice, which can take longer than the default 5 seconds while the other projects run.
vi.setConfig({ testTimeout: 30_000 });

/**
 * Loads a fresh copy of the adapter. With `server`, it loads with no
 * `document`, as on a server, so on React 16 and 17 it picks its server
 * fallback. React itself stays the one copy, since Node loads it.
 */
async function loadAdapter(server: boolean): Promise<Adapter> {
  vi.resetModules();
  if (server) vi.stubGlobal("document", undefined);
  try {
    return await import("../src/index.js");
  } finally {
    vi.unstubAllGlobals();
  }
}

/** Commits by component, counted in an effect, so only on the client. */
const commits = new Map<string, number>();

function useCommits(name: string): void {
  useEffect(() => {
    commits.set(name, (commits.get(name) ?? 0) + 1);
  });
}

/** Two order forms, built on one copy of the adapter. */
function makeApp({ define, each, field, pipe, useFieldState, useForm, useRows, useSubmitStatus, useTextRef, useWebSubmit, withFields, withRows }: Adapter) {
  const order = pipe(define, withFields, withRows)((props: { customer: string }) => ({
    fields: { customer: field(""), note: field(""), lines: each({ sku: field(""), item: field("") }, { keyOf: ({ sku }) => sku }) },
    defaultValues: { customer: props.customer, note: `For ${props.customer}`, lines: [{ sku: "a", item: "pen" }, { sku: "b", item: "ink" }] },
  }));

  function Text({ handle, label }: { readonly handle: StateHandle<string>; readonly label: string }) {
    useCommits(label);
    const { value, dirty } = useFieldState(handle);
    return <input ref={useTextRef(handle)} aria-label={label} data-dirty={dirty} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
  }

  function Note({ handle, label }: { readonly handle: StateHandle<string>; readonly label: string }) {
    const { value } = useFieldState(handle);
    return <textarea ref={useTextRef(handle)} aria-label={label} value={value} onChange={(event) => handle.setValue(event.target.value)} />;
  }

  function OrderForm({ customer }: { readonly customer: string }) {
    useCommits(`form ${customer}`);
    const form = useForm(order, { customer });
    const { handleSubmit, submitProps } = useWebSubmit(form);
    const lines = form.rows("lines");
    return (
      <form onSubmit={handleSubmit}>
        <Text handle={form.field("customer")} label={customer} />
        <Note handle={form.field("note")} label={`Note ${customer}`} />
        <output>{`${useSubmitStatus(form).status}: ${useFieldState(form.field("note")).value}`}</output>
        <ul>
          {useRows(lines).map((row) => (
            <li key={row.id}>{lines.field(row, "item").get().value}</li>
          ))}
        </ul>
        <button {...submitProps()}>Save</button>
      </form>
    );
  }

  return function App() {
    return (
      <main>
        <OrderForm customer="Ada" />
        <OrderForm customer="Grace" />
      </main>
    );
  };
}

/** The same controls as one `OrderForm` of `makeApp`, bound with `form.Field`. */
function makeFieldApp({ define, FormProvider, Subscribe, textProps, useForm, useFormContext }: Adapter) {
  const order = define({ defaultValues: { customer: "Ada", note: "For Ada" } });

  function Fields() {
    const form = useFormContext(order);
    return (
      <>
        <form.Field name="customer">{(customer) => <input {...textProps(customer)} aria-label="Ada" />}</form.Field>
        <form.Field name="note">{(note) => <textarea {...textProps(note)} aria-label="Note Ada" />}</form.Field>
        <Subscribe source={form} select={({ values }) => [values.customer, values.note]}>{(texts) => <output>{texts.join()}</output>}</Subscribe>
      </>
    );
  }

  return function App() {
    return <FormProvider form={useForm(order)}><Fields /></FormProvider>;
  };
}

const input = (container: HTMLElement, label: string): HTMLInputElement => {
  const found = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found === null) throw new Error(`no input ${label}`);
  return found;
};

/** Renders on the server copy of the adapter, then hydrates on a client copy after `before` ran on the HTML. */
async function serverThenClient(before: (container: HTMLElement) => void = () => {}, make = makeApp, controls = 12): Promise<HTMLElement> {
  const ServerApp = make(await loadAdapter(true));
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<ServerApp />);
  before(container);
  const served = [...container.querySelectorAll("input, textarea, output, li, button")];
  expect(served).toHaveLength(controls);

  const ClientApp = make(await loadAdapter(false));
  const recoverable = vi.fn<(error: unknown) => void>();
  commits.clear();
  await hydrate(container, <ClientApp />, recoverable);
  expect(recoverable).not.toHaveBeenCalled();
  expect([...container.querySelectorAll("input, textarea, output, li, button")]).toEqual(served);
  return container;
}

it("hydrates forms with no warning, and they stay live", async () => {
  const container = await serverThenClient();
  const customer = input(container, "Ada");
  expect(customer.value).toBe("Ada");
  expect([...container.querySelectorAll("li")].map((item) => item.textContent)).toEqual(["pen", "ink", "pen", "ink"]);
  await act(() => fireEvent.change(customer, { target: { value: "Lin" } }));
  expect(customer.value).toBe("Lin");
  expect(customer.getAttribute("data-dirty")).toBe("true");
  expect(input(container, "Grace").getAttribute("data-dirty")).toBe("false");
});

it("commits each field as often as the rest of the form when it hydrates", async () => {
  await serverThenClient();
  // StrictMode runs mount effects twice on React 18 and later, so the
  // count to match is the one from a component that reads no state.
  expect(commits.size).toBe(4);
  expect(new Set(commits.values()).size).toBe(1);
});

it("keeps text typed before it hydrates", async () => {
  const container = await serverThenClient((served) => {
    input(served, "Ada").value = "Lin";
  });
  expect(input(container, "Ada").value).toBe("Lin");
  expect(input(container, "Ada").getAttribute("data-dirty")).toBe("true");
  expect(input(container, "Grace").value).toBe("Grace");
});

const note = (container: HTMLElement, label: string) => {
  const found = container.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`);
  if (found === null) throw new Error(`no textarea ${label}`);
  return found;
};

it("keeps text typed in a textarea before it hydrates, also an emptied one", async () => {
  const container = await serverThenClient((served) => {
    note(served, "Note Ada").value = "Call first";
    note(served, "Note Grace").value = "";
  });
  const shown = () => [...container.querySelectorAll("output")].map(({ textContent }) => textContent);
  expect(note(container, "Note Ada").value).toBe("Call first");
  expect(note(container, "Note Grace").value).toBe("");
  expect(shown()).toEqual(["idle: Call first", "idle: "]);
  await act(() => fireEvent.change(note(container, "Note Ada"), { target: { value: "Call later" } }));
  expect(shown()).toEqual(["idle: Call later", "idle: "]);
});

it("hydrates form.Field and Subscribe, and keeps text typed before", async () => {
  const container = await serverThenClient(
    (served) => {
      input(served, "Ada").value = "Lin";
      note(served, "Note Ada").value = "Call first";
    },
    makeFieldApp,
    3,
  );
  const shown = () => container.querySelector("output")?.textContent;
  expect([input(container, "Ada").value, note(container, "Note Ada").value, shown()]).toEqual(["Lin", "Call first", "Lin,Call first"]);
  await act(() => fireEvent.change(note(container, "Note Ada"), { target: { value: "Call later" } }));
  expect(shown()).toBe("Lin,Call later");
});
