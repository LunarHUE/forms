import { type ProbeSource, startSourceProbe, testIds } from "@lunarhue/forms-e2e/contract";
import { useEffect, useRef } from "react";

interface SourceProbeProps {
  readonly source: ProbeSource;
}

/** The state probe of a form, started once the page has hydrated. */
export function SourceProbe({ source }: SourceProbeProps) {
  const element = useRef<HTMLPreElement>(null);
  useEffect(() => (element.current ? startSourceProbe(element.current, source) : undefined), [source]);
  return <pre ref={element} data-testid={testIds.probe} />;
}
