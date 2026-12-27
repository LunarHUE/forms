type Step<A, B> = (value: A) => B;

/**
 * Applies steps from left to right, each to what the one before it returned:
 *
 * ```ts
 * const defineTeam = pipe(define, withAudit, withFields, withRows);
 * ```
 *
 * is `withRows(withFields(withAudit(define)))`. Each step runs once, here. The
 * result can start another `pipe`. It takes at most ten steps.
 */
// Contextual overloads let TypeScript instantiate a generic step against
// the previous result. A recursive tuple would lose that inference.
export function pipe<A>(value: A): A;
export function pipe<A, B>(value: A, s1: Step<A, B>): B;
export function pipe<A, B, C>(value: A, s1: Step<A, B>, s2: Step<B, C>): C;
export function pipe<A, B, C, D>(value: A, s1: Step<A, B>, s2: Step<B, C>, s3: Step<C, D>): D;
export function pipe<A, B, C, D, E>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
): E;
export function pipe<A, B, C, D, E, F>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
): F;
export function pipe<A, B, C, D, E, F, G>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
  s6: Step<F, G>,
): G;
export function pipe<A, B, C, D, E, F, G, H>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
  s6: Step<F, G>,
  s7: Step<G, H>,
): H;
export function pipe<A, B, C, D, E, F, G, H, I>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
  s6: Step<F, G>,
  s7: Step<G, H>,
  s8: Step<H, I>,
): I;
export function pipe<A, B, C, D, E, F, G, H, I, J>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
  s6: Step<F, G>,
  s7: Step<G, H>,
  s8: Step<H, I>,
  s9: Step<I, J>,
): J;
export function pipe<A, B, C, D, E, F, G, H, I, J, K>(
  value: A,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
  s6: Step<F, G>,
  s7: Step<G, H>,
  s8: Step<H, I>,
  s9: Step<I, J>,
  s10: Step<J, K>,
): K;
export function pipe(value: unknown, ...steps: Step<unknown, unknown>[]): unknown {
  for (const step of steps) value = step(value);
  return value;
}
