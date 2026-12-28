import reactPackage from "@lunarhue/forms-react/package.json";

export interface Version {
  /** The version number, also the URL segment for an older version. */
  readonly id: string;
  /** The latest version's URLs have no version segment. */
  readonly latest: boolean;
}

/** The guides target 0.3 while the release branch still carries 0.2 manifests. */
export const LATEST_VERSION: string = reactPackage.version.startsWith("0.2.") ? "0.3.0" : reactPackage.version;

/** Newest first. */
export const VERSIONS: readonly Version[] = [{ id: LATEST_VERSION, latest: true }];

export const isVersion = (value: string): boolean => VERSIONS.some((version) => version.id === value);
