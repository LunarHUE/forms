import type { StorageLike } from "@lunarhue/forms-react";
import type { Post } from "./api.js";

export const draftKey = (id: string) => `example:post-draft:${id}`;

/** What was last published under each key. This page needs no draft of it. */
const published = new Map<string, string>();

/** `localStorage`, except that saving the published text removes the draft. */
export const draftStorage: StorageLike = {
  getItem: (key) => localStorage.getItem(key),
  setItem(key, text) {
    // `withPersist` writes when the page is idle, which can be after the post was published.
    if (text === published.get(key)) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
  },
  removeItem: (key) => localStorage.removeItem(key),
};

/** Drops the draft of a published post, unless it has newer edits. */
export function dropPublishedDraft(id: string, post: Post): void {
  const key = draftKey(id);
  const text = JSON.stringify(post);
  published.set(key, text);
  try {
    if (localStorage.getItem(key) === text) localStorage.removeItem(key);
  } catch {
    // Storage is blocked, which mustn't make the publish fail.
  }
}
