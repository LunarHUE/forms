import { fireEvent } from "@testing-library/dom";
import { useReducer } from "react";
import { expect, it, vi } from "vitest";
import { define, useFieldState, useForm } from "../src/index.js";
import { act, render } from "./render.js";

// Fast Refresh runs an edited module again and keeps its components' state.
// Here `load` stands for the module body and assigning `signUp` for the reload.
const load = (name: string) => define({ defaultValues: { name } });
let signUp = load("first");

function Page() {
  const name = useForm(signUp).field("name");
  const { value } = useFieldState(name);
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  return (
    <>
      <input aria-label="name" value={value} onChange={(event) => name.setValue(event.target.value)} />
      <button type="button" onClick={rerender}>
        Rerender
      </button>
    </>
  );
}

it("makes a form from a new definition without remounting the page", async () => {
  const { container } = await render(<Page />);
  const input = container.querySelector("input");
  expect(input?.value).toBe("first");

  signUp = load("second");
  await act(() => fireEvent.click(container.querySelector("button") ?? container));
  expect(container.querySelector("input")).toBe(input);
  expect(input?.value).toBe("second");
});

function Inline() {
  const name = useForm(define({ defaultValues: { name: "first" } })).field("name");
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  return (
    <>
      <input value={useFieldState(name).value} onChange={(event) => name.setValue(event.target.value)} />
      <button type="button" onClick={rerender}>
        Rerender
      </button>
    </>
  );
}

it("keeps its form when every render makes a definition", async () => {
  const { container } = await render(<Inline />);
  const input = container.querySelector("input") ?? document.createElement("input");
  vi.mocked(console.error).mockImplementation(() => {});
  await act(() => fireEvent.change(input, { target: { value: "edited" } }));
  await act(() => fireEvent.click(container.querySelector("button") ?? container));
  await act(() => fireEvent.click(container.querySelector("button") ?? container));
  expect(input.value).toBe("edited");
  const warnings = vi.mocked(console.error).mock.calls.map((args) => args.map(String).join(" "));
  expect(warnings.length).toBeGreaterThan(0);
  for (const warning of warnings) expect(warning).toContain("form:unstable");
  vi.mocked(console.error).mockClear();
});
