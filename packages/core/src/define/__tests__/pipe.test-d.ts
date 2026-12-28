import { expectTypeOf, it } from "vitest";
import { pipe } from "../pipe.js";

const identity = <T>(value: T) => value;
declare function install<K extends string, V>(name: K, value: V): <T extends object>(base: T) => T & Record<K, V>;

it("preserves intermediate types through ten steps", () => {
  const prefix = pipe({ title: "title" }, install("history", { undo: () => 1 }), identity);
  const result = pipe(
    prefix,
    (form) => form.history.undo(),
    identity,
    (n) => n.toFixed(),
    identity,
    (s) => s.length,
    (n) => ({ count: n }),
    identity,
    (state) => state.count,
    (count) => count.toString(),
    (text) => text.toUpperCase(),
  );
  expectTypeOf(result).toEqualTypeOf<string>();
  // @ts-expect-error The last step returned a string.
  result.toFixed();
  // @ts-expect-error A step receives the previous output.
  pipe(prefix, (form) => form.title, (n: number) => n.toFixed());
  // @ts-expect-error Extra features are unavailable on this prefix.
  prefix.autosave.flush();
});

declare const define: <V>(config: { defaultValues: V }) => V;
it("preserves generic definition inference across calls", () => {
  const wrapped = pipe(define, identity, identity);
  wrapped({ defaultValues: { email: "" } }).email.toUpperCase();
  expectTypeOf(wrapped({ defaultValues: { age: 1 } }).age).toEqualTypeOf<number>();
  // @ts-expect-error Each invocation infers its own values.
  void wrapped({ defaultValues: { email: "" } }).age;
});
