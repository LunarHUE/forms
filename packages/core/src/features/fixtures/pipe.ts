/** A plain left-to-right pipe that knows nothing about features, for the tests. */
export function pipe<A>(base: A): A;
export function pipe<A, B>(base: A, ab: (a: A) => B): B;
export function pipe<A, B, C>(base: A, ab: (a: A) => B, bc: (b: B) => C): C;
export function pipe<A, B, C, D>(base: A, ab: (a: A) => B, bc: (b: B) => C, cd: (c: C) => D): D;
export function pipe(base: unknown, ...steps: ((value: unknown) => unknown)[]): unknown {
  let value = base;
  for (const step of steps) value = step(value);
  return value;
}
