import type { Many } from "./errors.js";

/**
 * When a check first runs. `"input"` runs it on the first write, `"blur"` on
 * the first blur, `"submit"` on the first submit. After its first run it runs
 * on every input.
 */
export type ValidateTiming = "input" | "blur" | "submit";

/**
 * What a check returns. `undefined`, `null` or an empty list mean the value
 * passed. Anything else is one error or a list of errors.
 */
export type ValidatorResult<E> = Many<E> | undefined | null;
