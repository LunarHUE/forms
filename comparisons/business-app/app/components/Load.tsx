import { type ReactNode, Suspense, use, useState } from "react";
import { Loading } from "./Loading";

interface LoadProps<T> {
  readonly load: () => Promise<T>;
  readonly children: (data: T) => ReactNode;
}

function Loaded<T>({ data, children }: { readonly data: Promise<T>; readonly children: (data: T) => ReactNode }) {
  return children(use(data));
}

/** Loads once per mount, then renders its children with the data. Change its `key` to load again. */
export function Load<T>({ load, children }: LoadProps<T>) {
  // The promise is kept above the boundary, since `use` drops the state of a component that suspends as it mounts.
  const [data] = useState(load);
  return (
    <Suspense fallback={<Loading />}>
      <Loaded data={data}>{children}</Loaded>
    </Suspense>
  );
}
