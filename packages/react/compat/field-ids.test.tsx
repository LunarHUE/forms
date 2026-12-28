import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { act, hydrate, modern, render } from "./render.js";

type Adapter = typeof import("../src/index.js");

// It loads the adapter twice, as in ssr.test.tsx.
vi.setConfig({ testTimeout: 30_000 });

/** Loads a fresh copy of the adapter. With `server`, there is no `document` while it loads. */
async function loadAdapter(server: boolean): Promise<Adapter> {
  vi.resetModules();
  if (server) vi.stubGlobal("document", undefined);
  try {
    return await import("../src/index.js");
  } finally {
    vi.unstubAllGlobals();
  }
}

function makeApp({ define, textProps, useForm }: Adapter, ids: readonly (string | undefined)[] = [undefined, undefined]) {
  const profile = define({ defaultValues: { name: "Ada" } });
  return function App() {
    const form = useForm(profile);
    return (
      <>
        {ids.map((id, index) => (
          <form.Field key={index} name="name">
            {(name) => (
              <div>
                <label htmlFor={id ?? name.id}>Name</label>
                <input {...textProps(name, { id, describedBy: name.descriptionId })} />
                <p id={name.descriptionId}>Your name</p>
                {name.errors.length > 0 && <p id={id === undefined ? name.errorId : `${id}---error`}>{name.errors[0]?.message}</p>}
              </div>
            )}
          </form.Field>
        ))}
        <button type="button" onClick={() => form.field("name").setErrors({ message: "Taken" })}>refuse</button>
      </>
    );
  };
}

const inputs = (container: HTMLElement) => [...container.querySelectorAll("input")];

/** Gives the field an error. Returns the text of each control's labels, and of the elements that describe it, in its own `div`. */
async function associations(container: HTMLElement) {
  await act(() => container.querySelector("button")?.click());
  return inputs(container).map((control) => [
    [...(control.labels ?? [])].map(({ textContent }) => textContent),
    control.getAttribute("aria-describedby")?.split(" ").map((id) => {
      const element = document.getElementById(id);
      return control.parentElement?.contains(element) ? element?.textContent : "missing";
    }),
  ]);
}
const associated = [["Name"], ["Your name", "Taken"]];

/** Renders on the server copy of the adapter, then hydrates on a client copy. The setup file fails a test in which React 16 or 17 warns of a mismatch. */
async function hydrateApp(ids?: readonly string[]) {
  const Server = makeApp(await loadAdapter(true), ids);
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(<Server />);
  const served = inputs(container).map(({ id }) => id);
  const Client = makeApp(await loadAdapter(false), ids);
  const recoverable = vi.fn<(error: unknown) => void>();
  await hydrate(container, <Client />, recoverable);
  expect(recoverable).not.toHaveBeenCalled();
  return { container, served, hydrated: inputs(container).map(({ id }) => id) };
}

it("gives each form.Field its own ids", async () => {
  const App = makeApp(await loadAdapter(false));
  const { container } = await render(<App />);
  expect(await associations(container)).toEqual([associated, associated]);
});

it("hydrates with no warning, and has ids after it", async () => {
  const { container, served, hydrated } = await hydrateApp();
  // React 16 and 17 have none until the field has mounted. React 18 keeps the server's.
  expect(served.map((id) => id !== "")).toEqual([modern, modern]);
  expect(hydrated.map((id, index) => id === served[index])).toEqual([modern, modern]);
  expect(await associations(container)).toEqual([associated, associated]);
});

it("has an id of your own in the server's HTML too", async () => {
  const { container, served, hydrated } = await hydrateApp(["first", "second"]);
  expect([served, hydrated]).toEqual([["first", "second"], ["first", "second"]]);
  expect(await associations(container)).toEqual([associated, associated]);
});
