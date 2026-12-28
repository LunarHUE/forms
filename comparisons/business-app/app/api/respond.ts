/** Stands in for the network when a form submits. Reads are async but answer at once. */
export async function respond<T>(data: T): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, 400));
  return data;
}

/** What a request that the server can refuse gives. `Field` is the path of the field at fault. */
export type Result<Data, Field extends string = never> =
  | { readonly ok: true; readonly data: Data }
  | { readonly ok: false; readonly field: Field; readonly message: string };
