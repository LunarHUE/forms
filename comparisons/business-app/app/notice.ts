import { createStore } from "./store";

export interface Notice {
  readonly message: string;
}

/** The confirmation at the bottom of the app. The shell clears it when the page changes. */
export const notice = createStore<Notice | undefined>(undefined);

export const notify = (message: string) => notice.set({ message });
export const clearNotice = () => notice.set(undefined);
