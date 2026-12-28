import { bytes } from "@/components/daybook/metrics";

import { BundleChart } from "./BundleChart";
import { IMPLEMENTATIONS, type Implementations, type ServerSize } from "./implementations";

export interface ServerSizesProps {
  versions: Implementations;
  /** From server-sizes.json. Empty until the comparisons are built. */
  sizes: readonly ServerSize[];
}

/** The code each version runs on the server. None of it reaches a visitor. */
export function ServerSizes({ versions, sizes }: ServerSizesProps) {
  const measured = versions.map((id) => ({ id, size: sizes.find((entry) => entry.id === id) }));
  return (
    <BundleChart
      title="Server code that reads the URL"
      columns={["server.ts + readers"]}
      rows={measured.map(({ id, size }) => ({ id, sizes: size && [size.readers] }))}
      note={(encoding) => (
        <>
          <p>
            This counts server.ts and any readers it imports, without the shared page.ts and trails.ts. It stays on the
            server, and neither version sends JavaScript to the browser.
          </p>
          <p className="mt-2">
            These docs have no server, so the preview runs the same GET function in your browser. The script for that
            is{" "}
            {measured
              .map(
                ({ id, size }) =>
                  `${size ? bytes(size.preview[encoding]) : "not measured"} for ${IMPLEMENTATIONS[id].label}`,
              )
              .join(" and ")}
            . A real site wouldn't ship it.
          </p>
        </>
      )}
    />
  );
}
